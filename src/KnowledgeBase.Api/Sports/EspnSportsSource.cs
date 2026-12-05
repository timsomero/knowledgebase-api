using System.Globalization;
using System.Text.Json;

namespace KnowledgeBase.Api.Sports;

// Reads a team's schedule (past scores and upcoming games) from site.api.espn.com, the JSON behind ESPN's
// own pages. It is not an official API: it needs no key or account and is widely used by hobby projects,
// but it can change without notice. SportsService keeps what it fetches, so it is asked only a few times
// an hour at most. The regular season and the playoffs are separate lists, so both are asked for; a team
// with no playoff games yet just gets an empty list.
public sealed class EspnSportsSource(IHttpClientFactory httpClients) : ISportsSource
{
    public const string ClientName = "espn";
    private const string BaseUrl = "https://site.api.espn.com/apis/site/v2/sports";

    public async Task<IReadOnlyList<SportsGame>> FetchAsync(SportsTeam team, CancellationToken cancellationToken)
    {
        var url = $"{BaseUrl}/{team.League}/teams/{team.Slug}/schedule";
        var regular = await FetchScheduleAsync(team, url, cancellationToken);
        IReadOnlyList<SportsGame> playoffs;
        try
        {
            playoffs = await FetchScheduleAsync(team, url + "?seasontype=3", cancellationToken);
        }
        catch (Exception ex) when (ex is SportsUnavailableException or HttpRequestException)
        {
            playoffs = []; // the regular season is enough to show something
        }
        return regular.Concat(playoffs).DistinctBy(g => g.Id).OrderBy(g => g.Start).ToList();
    }

    private async Task<IReadOnlyList<SportsGame>> FetchScheduleAsync(SportsTeam team, string url, CancellationToken cancellationToken)
    {
        var http = httpClients.CreateClient(ClientName);
        using var response = await http.GetAsync(url, cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new SportsUnavailableException($"ESPN answered {(int)response.StatusCode} for {team.Name}.");
        await using var body = await response.Content.ReadAsStreamAsync(cancellationToken);
        JsonDocument doc;
        try
        {
            doc = await JsonDocument.ParseAsync(body, cancellationToken: cancellationToken);
        }
        catch (JsonException)
        {
            throw new SportsUnavailableException($"ESPN didn't send a schedule for {team.Name}.");
        }
        using (doc)
            return Parse(team, doc.RootElement);
    }

    // Pulled out so it can be checked against a saved answer.
    public static IReadOnlyList<SportsGame> Parse(SportsTeam team, JsonElement root)
    {
        var games = new List<SportsGame>();
        if (!root.TryGetProperty("events", out var events) || events.ValueKind != JsonValueKind.Array)
            return games;
        foreach (var e in events.EnumerateArray())
        {
            var id = Str(e, "id");
            if (id is null || !DateTimeOffset.TryParse(Str(e, "date"), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var start))
                continue;
            if (!e.TryGetProperty("competitions", out var comps) || comps.ValueKind != JsonValueKind.Array || comps.GetArrayLength() == 0)
                continue;
            var comp = comps[0];
            if (!comp.TryGetProperty("competitors", out var competitors) || competitors.ValueKind != JsonValueKind.Array)
                continue;

            JsonElement? us = null, them = null;
            foreach (var c in competitors.EnumerateArray())
            {
                var abbr = c.TryGetProperty("team", out var t) ? Str(t, "abbreviation") : null;
                if (string.Equals(abbr, team.Slug, StringComparison.OrdinalIgnoreCase) && us is null)
                    us = c;
                else
                    them = c;
            }
            if (us is null || them is null)
                continue;

            // The status is on the competition (and sometimes only on the event).
            var statusType = StatusType(comp) ?? StatusType(e);
            var state = statusType is { } st ? Str(st, "state") ?? "pre" : "pre";
            var detail = statusType is { } st2 ? Str(st2, "shortDetail") ?? Str(st2, "detail") : null;
            var completed = statusType is { } st3 && st3.TryGetProperty("completed", out var done) && done.ValueKind == JsonValueKind.True;

            int? score = state == "pre" ? null : Score(us.Value);
            int? oppScore = state == "pre" ? null : Score(them.Value);
            bool? won = completed && us.Value.TryGetProperty("winner", out var w) && w.ValueKind is JsonValueKind.True or JsonValueKind.False
                ? w.ValueKind == JsonValueKind.True
                : completed && score is not null && oppScore is not null && score != oppScore ? score > oppScore : null;

            var opp = them.Value.TryGetProperty("team", out var ot) ? ot : default;
            games.Add(new SportsGame(
                id,
                team.Key,
                start.ToUniversalTime(),
                Str(us.Value, "homeAway") == "home",
                (opp.ValueKind == JsonValueKind.Object ? Str(opp, "abbreviation") : null) ?? "TBD",
                opp.ValueKind == JsonValueKind.Object ? Str(opp, "shortDisplayName") ?? Str(opp, "nickname") : null,
                state,
                detail,
                score,
                oppScore,
                won));
        }
        return games;
    }

    private static JsonElement? StatusType(JsonElement e) =>
        e.TryGetProperty("status", out var s) && s.ValueKind == JsonValueKind.Object && s.TryGetProperty("type", out var t) && t.ValueKind == JsonValueKind.Object
            ? t : null;

    // The schedule sends {"value": 121.0, "displayValue": "121"}; the scoreboard sends "121".
    private static int? Score(JsonElement competitor)
    {
        if (!competitor.TryGetProperty("score", out var s))
            return null;
        return s.ValueKind switch
        {
            JsonValueKind.Number => (int)s.GetDouble(),
            JsonValueKind.String => int.TryParse(s.GetString(), out var n) ? n : null,
            JsonValueKind.Object when s.TryGetProperty("value", out var v) && v.ValueKind == JsonValueKind.Number => (int)v.GetDouble(),
            JsonValueKind.Object => int.TryParse(Str(s, "displayValue"), out var d) ? d : null,
            _ => null,
        };
    }

    private static string? Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v)
            ? v.ValueKind switch
            {
                JsonValueKind.String => v.GetString(),
                JsonValueKind.Number => v.GetRawText(),
                _ => null,
            }
            : null;
}

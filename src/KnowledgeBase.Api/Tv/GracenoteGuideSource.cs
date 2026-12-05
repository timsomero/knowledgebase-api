using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace KnowledgeBase.Api.Tv;

// Reads the antenna (over-the-air) lineup for a ZIP code from tvlistings.gracenote.com, the free listings
// site Gracenote runs (the data behind most US TV guides). It is not an official API: it needs no account,
// but it can change or start refusing requests without notice. The same request is used by open source
// guide grabbers such as gracenote2epg. TvGuideService keeps what it fetches, so it is asked only a few
// times a day.
public sealed class GracenoteGuideSource(IHttpClientFactory httpClients, string postalCode) : ITvGuideSource
{
    public const string ClientName = "gracenote";
    private const string GridUrl = "https://tvlistings.gracenote.com/api/grid";

    public async Task<TvGuideBlock> FetchAsync(DateTimeOffset start, int hours, CancellationToken cancellationToken)
    {
        var query = new (string Key, string Value)[]
        {
            ("aid", "orbebb"),
            ("TMSID", ""),
            ("AffiliateID", "lat"),
            ("lineupId", $"USA-OTA{postalCode}-DEFAULT"),
            ("timespan", hours.ToString(CultureInfo.InvariantCulture)),
            ("headendId", "lineupId"),
            ("country", "USA"),
            ("device", "-"),
            ("postalCode", postalCode),
            ("time", start.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture)),
            ("isOverride", "true"),
            ("pref", "-"),
            ("userId", "-"),
        };
        var url = GridUrl + "?" + string.Join("&", query.Select(p => $"{p.Key}={Uri.EscapeDataString(p.Value)}"));

        var http = httpClients.CreateClient(ClientName);
        using var response = await http.GetAsync(url, cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new TvGuideUnavailableException($"Gracenote answered {(int)response.StatusCode}.");
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        Grid grid;
        try
        {
            grid = JsonSerializer.Deserialize<Grid>(body) ?? new Grid();
        }
        catch (JsonException)
        {
            // A "verify you're human" page instead of listings.
            throw new TvGuideUnavailableException("Gracenote didn't send listings.");
        }

        var channels = new List<TvChannel>();
        var airings = new List<TvAiring>();
        foreach (var station in grid.Channels ?? [])
        {
            if (string.IsNullOrWhiteSpace(station.ChannelId) || string.IsNullOrWhiteSpace(station.ChannelNo))
                continue;
            channels.Add(new TvChannel(station.ChannelId, station.ChannelNo.Trim(), station.CallSign?.Trim() ?? "", Network(station.AffiliateName)));
            foreach (var e in station.Events ?? [])
            {
                if (e.Program?.Title is not { Length: > 0 } title
                    || !DateTimeOffset.TryParse(e.StartTime, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var from)
                    || !DateTimeOffset.TryParse(e.EndTime, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var to))
                    continue;
                var flags = e.Flag ?? [];
                int? year = int.TryParse(e.Program.ReleaseYear, out var y) ? y : null;
                airings.Add(new TvAiring(
                    station.ChannelId,
                    from.ToUniversalTime(),
                    to.ToUniversalTime(),
                    title.Trim(),
                    string.IsNullOrWhiteSpace(e.Program.EpisodeTitle) ? null : e.Program.EpisodeTitle.Trim(),
                    year,
                    flags.Contains("New", StringComparer.OrdinalIgnoreCase) || flags.Contains("Premiere", StringComparer.OrdinalIgnoreCase),
                    flags.Contains("Live", StringComparer.OrdinalIgnoreCase)));
            }
        }
        return new TvGuideBlock(channels, airings);
    }

    // "FOX Affiliate" → "FOX"; long names are left out rather than crowding the grid.
    private static string? Network(string? affiliate)
    {
        if (string.IsNullOrWhiteSpace(affiliate))
            return null;
        var name = affiliate.Replace("Affiliate", "", StringComparison.OrdinalIgnoreCase).Trim();
        return name.Length is > 0 and <= 12 ? name : null;
    }

    private sealed class Grid
    {
        [JsonPropertyName("channels")] public List<Station>? Channels { get; set; }
    }

    private sealed class Station
    {
        [JsonPropertyName("channelId")] public string? ChannelId { get; set; }
        [JsonPropertyName("channelNo")] public string? ChannelNo { get; set; }
        [JsonPropertyName("callSign")] public string? CallSign { get; set; }
        [JsonPropertyName("affiliateName")] public string? AffiliateName { get; set; }
        [JsonPropertyName("events")] public List<Event>? Events { get; set; }
    }

    private sealed class Event
    {
        [JsonPropertyName("startTime")] public string? StartTime { get; set; }
        [JsonPropertyName("endTime")] public string? EndTime { get; set; }
        [JsonPropertyName("flag")] public List<string>? Flag { get; set; }
        [JsonPropertyName("program")] public Program? Program { get; set; }
    }

    private sealed class Program
    {
        [JsonPropertyName("title")] public string? Title { get; set; }
        [JsonPropertyName("episodeTitle")] public string? EpisodeTitle { get; set; }
        [JsonPropertyName("releaseYear")] public string? ReleaseYear { get; set; }
    }
}

public sealed class TvGuideUnavailableException(string message) : Exception(message);

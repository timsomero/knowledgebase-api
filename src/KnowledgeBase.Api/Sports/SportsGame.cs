namespace KnowledgeBase.Api.Sports;

// The Detroit teams in the score ticker, in the order the ticker shows them. League and Slug are the path
// ESPN uses for the team (sports/{League}/teams/{Slug}).
public record SportsTeam(string Key, string Name, string League, string Slug);

public static class DetroitTeams
{
    public static readonly IReadOnlyList<SportsTeam> All =
    [
        new("pistons", "Pistons", "basketball/nba", "det"),
        new("redwings", "Red Wings", "hockey/nhl", "det"),
        new("lions", "Lions", "football/nfl", "det"),
    ];
}

// One game on a Detroit team's schedule. Start is UTC; the web app shows Detroit time.
// State is "pre" (not started), "in" (being played) or "post" (over). Detail is the source's short status,
// e.g. "Final", "Final/OT", "3rd 5:12" or "Postponed". Scores are null before the game starts.
public record SportsGame(
    string Id,
    string TeamKey,
    DateTimeOffset Start,
    bool Home,
    string Opponent,
    string? OpponentName,
    string State,
    string? Detail,
    int? Score,
    int? OpponentScore,
    bool? Won);

// Where the schedules come from: ESPN's public scoreboard data (EspnSportsSource) on Cloud Run, or made-up
// games (SampleSportsSource) for local runs.
public interface ISportsSource
{
    Task<IReadOnlyList<SportsGame>> FetchAsync(SportsTeam team, CancellationToken cancellationToken);
}

public sealed class SportsUnavailableException(string message) : Exception(message);

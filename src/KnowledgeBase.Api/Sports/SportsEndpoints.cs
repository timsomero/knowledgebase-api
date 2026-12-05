namespace KnowledgeBase.Api.Sports;

// The score ticker across the top of the app: the last two results, any game being played and the next two
// games for the Pistons, Red Wings and Lions. Times are UTC; the web app shows Detroit time. When the scores
// can't be had the list is empty and the web app hides the ticker.
public static class SportsEndpoints
{
    private const int Recent = 2;
    private const int Upcoming = 2;
    private static readonly TimeSpan RecentWithin = TimeSpan.FromDays(21);
    private static readonly TimeSpan UpcomingWithin = TimeSpan.FromDays(21);

    public record TeamView(string Key, string Name);
    public record GameView(string Team, DateTimeOffset Start, bool Home, string Opponent, string? OpponentName, string State, string? Detail, int? Score, int? OpponentScore, bool? Won);

    public static void MapSportsEndpoints(this IEndpointRouteBuilder app)
    {
        // GET /sports/ticker
        app.MapGet("/sports/ticker", async (SportsService sports, CancellationToken ct) =>
        {
            var now = DateTimeOffset.UtcNow;
            var games = await sports.GetAsync(ct);
            var shown = games
                .GroupBy(g => g.TeamKey)
                .SelectMany(team =>
                {
                    var past = team.Where(g => g.State == "post" && g.Start > now - RecentWithin).OrderBy(g => g.Start).TakeLast(Recent);
                    var live = team.Where(g => g.State == "in");
                    var next = team.Where(g => g.State == "pre" && g.Start > now.AddHours(-6) && g.Start < now + UpcomingWithin).OrderBy(g => g.Start).Take(Upcoming);
                    return past.Concat(live).Concat(next);
                })
                .OrderBy(g => DetroitTeams.All.ToList().FindIndex(t => t.Key == g.TeamKey))
                .ThenBy(g => g.Start)
                .Select(g => new GameView(g.TeamKey, g.Start, g.Home, g.Opponent, g.OpponentName, g.State, g.Detail, g.Score, g.OpponentScore, g.Won));
            return Results.Ok(new
            {
                teams = DetroitTeams.All.Select(t => new TeamView(t.Key, t.Name)),
                games = shown,
            });
        });
    }
}

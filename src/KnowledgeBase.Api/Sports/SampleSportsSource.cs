namespace KnowledgeBase.Api.Sports;

// Made-up games around today for local runs: two finished, one being played (Pistons) and two coming up
// for each team, so every look of the ticker shows.
public sealed class SampleSportsSource : ISportsSource
{
    private static readonly Dictionary<string, string[]> Opponents = new()
    {
        ["pistons"] = ["BOS", "MIA", "CLE", "NY", "CHI"],
        ["redwings"] = ["TOR", "CHI", "BOS", "MTL", "TB"],
        ["lions"] = ["GB", "MIN", "CHI", "DAL", "PHI"],
    };

    public Task<IReadOnlyList<SportsGame>> FetchAsync(SportsTeam team, CancellationToken cancellationToken)
    {
        var today = DateTimeOffset.UtcNow.Date;
        var opp = Opponents[team.Key];
        var football = team.Key == "lions";
        var step = football ? 7 : 2;
        var evening = TimeSpan.FromHours(football ? 18 : 23.5); // 1 PM / 7:30 PM Detroit
        var (win, loss) = team.Key switch
        {
            "pistons" => ((121, 113), (108, 112)),
            "redwings" => ((4, 2), (3, 4)),
            _ => ((27, 20), (17, 24)),
        };
        var games = new List<SportsGame>
        {
            new($"{team.Key}-1", team.Key, today.AddDays(-2 * step) + evening, true, opp[0], null, "post", "Final", win.Item1, win.Item2, true),
            new($"{team.Key}-2", team.Key, today.AddDays(-step) + evening, false, opp[1], null, "post", team.Key == "redwings" ? "Final/OT" : "Final", loss.Item1, loss.Item2, false),
        };
        if (team.Key == "pistons")
            games.Add(new($"{team.Key}-3", team.Key, DateTimeOffset.UtcNow.AddHours(-1), true, opp[2], null, "in", "3rd 5:12", 78, 71, null));
        games.Add(new($"{team.Key}-4", team.Key, today.AddDays(1) + evening, false, opp[3], null, "pre", null, null, null, null));
        games.Add(new($"{team.Key}-5", team.Key, today.AddDays(1 + step) + evening, true, opp[4], null, "pre", null, null, null, null));
        return Task.FromResult<IReadOnlyList<SportsGame>>(games);
    }
}

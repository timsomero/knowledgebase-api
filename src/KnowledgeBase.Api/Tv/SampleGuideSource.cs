namespace KnowledgeBase.Api.Tv;

// Made-up listings for Detroit's antenna channels, for local in-memory runs (no network needed). The same
// shows come back for the same hours, so searching works the way it will with real listings.
public sealed class SampleGuideSource : ITvGuideSource
{
    private static readonly TvChannel[] Channels =
    [
        new("s2.1", "2.1", "WJBK", "FOX"),
        new("s2.2", "2.2", "Movies!", null),
        new("s4.1", "4.1", "WDIV", "NBC"),
        new("s7.1", "7.1", "WXYZ", "ABC"),
        new("s7.2", "7.2", "Bounce", null),
        new("s20.1", "20.1", "WMYD", "MyNet"),
        new("s50.1", "50.1", "WKBD", "CW"),
        new("s56.1", "56.1", "WTVS", "PBS"),
        new("s56.2", "56.2", "WTVS-2", "PBS Kids"),
        new("s62.1", "62.1", "WWJ", "CBS"),
    ];

    // Each channel's shows, each 30, 60 or 120 minutes long, played in turn.
    private static readonly Dictionary<string, (string Title, int Minutes)[]> Shows = new()
    {
        ["s2.1"] = [("Fox 2 News", 60), ("Family Feud", 30), ("The Simpsons", 30), ("College Football", 120)],
        ["s2.2"] = [("The Big Country", 120), ("The Magnificent Seven", 120)],
        ["s4.1"] = [("Local 4 News", 60), ("NBC Nightly News", 30), ("Jeopardy!", 30), ("Dateline NBC", 60)],
        ["s7.1"] = [("7 Action News", 60), ("World News Tonight", 30), ("Wheel of Fortune", 30), ("College Football", 120)],
        ["s7.2"] = [("Tyler Perry's Sistas", 60), ("Movie: Baggage Claim", 120)],
        ["s20.1"] = [("Judge Mathis", 30), ("Hot Bench", 30), ("Family Feud", 30), ("Entertainment Tonight", 30)],
        ["s50.1"] = [("Fishing Flies", 60), ("Movie: Elf", 120)],
        ["s56.1"] = [("This Old House", 30), ("Ask This Old House", 30), ("Antiques Roadshow", 60), ("PBS NewsHour", 60), ("Detroit Performs", 30)],
        ["s56.2"] = [("Wild Kratts", 30), ("Odd Squad", 30), ("Daniel Tiger's Neighborhood", 30)],
        ["s62.1"] = [("CBS News Detroit", 60), ("Hawaii Five-0", 60), ("60 Minutes", 60)],
    };

    public Task<TvGuideBlock> FetchAsync(DateTimeOffset start, int hours, CancellationToken cancellationToken)
    {
        var end = start.AddHours(hours);
        var airings = new List<TvAiring>();
        foreach (var channel in Channels)
        {
            var shows = Shows[channel.Id];
            var cycle = shows.Sum(s => s.Minutes);
            // Start from the beginning of the day's cycle so a given hour always has the same show.
            var day = new DateTimeOffset(start.UtcDateTime.Date, TimeSpan.Zero);
            var at = day;
            var i = 0;
            while (at < end)
            {
                var (title, minutes) = shows[i % shows.Length];
                var finish = at.AddMinutes(minutes);
                if (finish > start)
                {
                    var episodeNo = (int)((at - day).TotalMinutes / cycle) + 1;
                    airings.Add(new TvAiring(channel.Id, at, finish, title,
                        title.StartsWith("Movie", StringComparison.Ordinal) || title.Contains("News") ? null : $"Episode {episodeNo}",
                        null, IsNew: at.Hour % 5 == 0, IsLive: title.Contains("News") || title.Contains("Football")));
                }
                at = finish;
                i++;
            }
        }
        return Task.FromResult(new TvGuideBlock(Channels, airings));
    }
}

using System.Collections.Concurrent;

namespace KnowledgeBase.Api.Sports;

// Answers the score ticker from the schedule source, one team at a time. A team's schedule is fetched once
// and kept for 30 minutes, or 3 minutes while one of its games is being played (or is about to start), so
// the source is asked a few times an hour at most however often the app is opened. When the source fails,
// the last good schedule keeps being used (for up to a day), and it isn't asked again for 5 minutes.
public sealed class SportsService(ISportsSource source, ILogger<SportsService> logger)
{
    private static readonly TimeSpan KeepFor = TimeSpan.FromMinutes(30);
    private static readonly TimeSpan KeepLiveFor = TimeSpan.FromMinutes(3);
    private static readonly TimeSpan RetryFailedAfter = TimeSpan.FromMinutes(5);
    private static readonly TimeSpan UseOldFor = TimeSpan.FromDays(1);

    private readonly ConcurrentDictionary<string, Entry> teams = new();

    private sealed class Entry
    {
        public IReadOnlyList<SportsGame>? Games;
        public DateTimeOffset FetchedAt;    // when Games was fetched
        public DateTimeOffset TriedAt;      // when the source was last asked
        public Task<IReadOnlyList<SportsGame>?>? Fetching;
        public readonly object Lock = new();
    }

    // Every team's games (whatever could be had); empty if the source has been down for a day.
    public async Task<IReadOnlyList<SportsGame>> GetAsync(CancellationToken cancellationToken)
    {
        var all = await Task.WhenAll(DetroitTeams.All.Select(t => TeamAsync(t, cancellationToken)));
        return all.SelectMany(g => g).ToList();
    }

    private async Task<IReadOnlyList<SportsGame>> TeamAsync(SportsTeam team, CancellationToken cancellationToken)
    {
        var entry = teams.GetOrAdd(team.Key, _ => new Entry());
        var now = DateTimeOffset.UtcNow;
        Task<IReadOnlyList<SportsGame>?>? fetching;
        lock (entry.Lock)
        {
            if (entry.Fetching is null && NeedsFetch(entry, now))
            {
                entry.TriedAt = now;
                entry.Fetching = FetchAsync(team, entry);
            }
            fetching = entry.Fetching;
        }
        if (fetching is not null)
        {
            try
            {
                await fetching.WaitAsync(TimeSpan.FromSeconds(15), cancellationToken);
            }
            catch (TimeoutException)
            {
                // Answer with what's kept; the fetch carries on for next time.
            }
        }
        lock (entry.Lock)
            return entry.Games is not null && now - entry.FetchedAt < UseOldFor ? entry.Games : [];
    }

    private async Task<IReadOnlyList<SportsGame>?> FetchAsync(SportsTeam team, Entry entry)
    {
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            var games = await source.FetchAsync(team, timeout.Token);
            lock (entry.Lock)
            {
                entry.Games = games;
                entry.FetchedAt = DateTimeOffset.UtcNow;
            }
            return games;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "The {Team} schedule couldn't be fetched", team.Name);
            return null;
        }
        finally
        {
            lock (entry.Lock)
                entry.Fetching = null;
        }
    }

    private static bool NeedsFetch(Entry entry, DateTimeOffset now)
    {
        if (entry.Games is null || entry.TriedAt > entry.FetchedAt) // never fetched, or the last try failed
            return now - entry.TriedAt > RetryFailedAfter;
        var live = entry.Games.Any(g => g.State == "in" || (g.State == "pre" && g.Start <= now.AddMinutes(10) && g.Start > now.AddHours(-6)));
        return now - entry.FetchedAt > (live ? KeepLiveFor : KeepFor);
    }
}

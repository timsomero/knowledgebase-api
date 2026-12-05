using System.Collections.Concurrent;

namespace KnowledgeBase.Api.Tv;

// Answers the TV screen from the listings source, a few hours at a time. Each 3-hour block (lined up on
// 00:00, 03:00, 06:00... UTC) is fetched once and kept for six hours, so opening the guide or searching
// again doesn't ask Gracenote again, and two days of listings take 16 requests at most.
// Only the channels listed in `channels` (e.g. "2.1", "7.1") are shown; an empty list shows them all.
public sealed class TvGuideService(ITvGuideSource source, ILogger<TvGuideService> logger, IReadOnlyCollection<string> channels)
{
    // The channels shown unless TV_GUIDE_CHANNELS says otherwise: Detroit's main network stations.
    public static readonly string[] DefaultChannels = ["2.1", "4.1", "7.1", "20.1", "50.1", "62.1"];

    private readonly HashSet<string> shown = channels.Select(Normalize).ToHashSet();

    // Gracenote writes "7.1"; people also write "7-1" or "7".
    private static string Normalize(string number)
    {
        var n = number.Trim().Replace('-', '.');
        return n.Contains('.') ? n : n + ".1";
    }

    private const int BlockHours = 3;
    private static readonly TimeSpan KeepFor = TimeSpan.FromHours(6);
    private static readonly TimeSpan RetryFailedAfter = TimeSpan.FromMinutes(5);

    private readonly ConcurrentDictionary<DateTimeOffset, Entry> blocks = new();
    private readonly SemaphoreSlim fetching = new(3); // at most three requests to the source at once

    private sealed record Entry(DateTimeOffset FetchedAt, Lazy<Task<TvGuideBlock>> Block);

    // The channels and everything showing on them between `from` and `to`.
    public async Task<TvGuideBlock> GetAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken)
    {
        var starts = new List<DateTimeOffset>();
        for (var start = BlockStart(from); start < to; start = start.AddHours(BlockHours))
            starts.Add(start);
        var fetched = await Task.WhenAll(starts.Select(s => BlockAsync(s, cancellationToken)));

        // Blocks overlap at their edges (a movie from 2:00 to 4:00 is in both), so keep one of each.
        var found = new Dictionary<string, TvChannel>();
        var airings = new Dictionary<(string, DateTimeOffset), TvAiring>();
        foreach (var block in fetched)
        {
            foreach (var channel in block.Channels)
                if (shown.Count == 0 || shown.Contains(Normalize(channel.Number)))
                    found.TryAdd(channel.Id, channel);
            foreach (var airing in block.Airings)
                if (found.ContainsKey(airing.ChannelId) && airing.End > from && airing.Start < to)
                    airings.TryAdd((airing.ChannelId, airing.Start), airing);
        }
        return new TvGuideBlock(
            found.Values.OrderBy(c => ChannelOrder(c.Number)).ThenBy(c => c.CallSign).ToList(),
            airings.Values.OrderBy(a => a.Start).ToList());
    }

    private async Task<TvGuideBlock> BlockAsync(DateTimeOffset start, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow;
        // Forget blocks that have ended.
        foreach (var old in blocks.Keys.Where(k => k.AddHours(BlockHours) < now.AddHours(-1)))
            blocks.TryRemove(old, out _);

        var entry = blocks.AddOrUpdate(start,
            _ => NewEntry(start),
            (_, existing) => IsStale(existing, now) ? NewEntry(start) : existing);
        try
        {
            return await entry.Block.Value.WaitAsync(cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // Keep the failure for a few minutes, so a blocked source isn't asked again on every tap.
            logger.LogWarning(ex, "TV listings for {Start:u} couldn't be fetched", start);
            throw;
        }
    }

    private Entry NewEntry(DateTimeOffset start) => new(DateTimeOffset.UtcNow, new Lazy<Task<TvGuideBlock>>(async () =>
    {
        await fetching.WaitAsync();
        try
        {
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            return await source.FetchAsync(start, BlockHours, timeout.Token);
        }
        finally
        {
            fetching.Release();
        }
    }));

    private static bool IsStale(Entry entry, DateTimeOffset now)
    {
        var task = entry.Block.Value;
        if (task.IsFaulted || task.IsCanceled)
            return now - entry.FetchedAt > RetryFailedAfter;
        return task.IsCompletedSuccessfully && now - entry.FetchedAt > KeepFor;
    }

    private static DateTimeOffset BlockStart(DateTimeOffset at)
    {
        var utc = at.ToUniversalTime();
        return new DateTimeOffset(utc.Year, utc.Month, utc.Day, utc.Hour - utc.Hour % BlockHours, 0, 0, TimeSpan.Zero);
    }

    // "7.1" before "7.2" before "20.1" (not text order, which puts "20.1" before "7.1").
    public static (int, int, string) ChannelOrder(string number)
    {
        var parts = number.Split('.', '-');
        int major = int.TryParse(parts[0], out var m) ? m : int.MaxValue;
        int minor = parts.Length > 1 && int.TryParse(parts[1], out var n) ? n : 0;
        return (major, minor, number);
    }
}

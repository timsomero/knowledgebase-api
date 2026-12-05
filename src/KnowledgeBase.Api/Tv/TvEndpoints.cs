namespace KnowledgeBase.Api.Tv;

// The TV guide (opened from the TV button on Notes): what's on Detroit's antenna channels over the next few
// hours, and a search for a show over the next two days. Times are UTC; the web app shows Detroit time.
public static class TvEndpoints
{
    private const int MaxHours = 8;
    private const int MaxSearchDays = 2;

    public record ChannelView(string Id, string Number, string CallSign, string? Network);
    public record AiringView(string ChannelId, DateTimeOffset Start, DateTimeOffset End, string Title, string? Episode, int? Year, bool IsNew, bool IsLive);

    public static void MapTvEndpoints(this IEndpointRouteBuilder app)
    {
        // GET /tv/now?hours=5 — every channel, with what's on from now until `hours` from now.
        app.MapGet("/tv/now", async (int? hours, TvGuideService guide, CancellationToken ct) =>
        {
            var span = Math.Clamp(hours ?? 5, 1, MaxHours);
            var from = DateTimeOffset.UtcNow;
            var to = from.AddHours(span);
            return await Answer(guide, from, to, ct, block => new
            {
                from,
                to,
                channels = block.Channels.Select(View),
                airings = block.Airings.Select(View),
            });
        });

        // GET /tv/search?q=antiques — showings over the next two days whose title or episode has every word.
        app.MapGet("/tv/search", async (string? q, int? days, TvGuideService guide, CancellationToken ct) =>
        {
            var words = (q ?? "").ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (words.Length == 0 || words.Sum(w => w.Length) < 2)
                return Results.BadRequest(new { error = "Type at least two letters of the show's name." });
            var from = DateTimeOffset.UtcNow;
            var to = from.AddDays(Math.Clamp(days ?? MaxSearchDays, 1, MaxSearchDays));
            return await Answer(guide, from, to, ct, block =>
            {
                var found = block.Airings
                    .Where(a => a.End > from)
                    .Where(a => words.All(w => $"{a.Title}\n{a.Episode}".Contains(w, StringComparison.OrdinalIgnoreCase)))
                    .ToList();
                var used = found.Select(a => a.ChannelId).ToHashSet();
                return new
                {
                    from,
                    to,
                    channels = block.Channels.Where(c => used.Contains(c.Id)).Select(View),
                    airings = found.Select(View),
                };
            });
        });
    }

    private static async Task<IResult> Answer<T>(TvGuideService guide, DateTimeOffset from, DateTimeOffset to, CancellationToken ct, Func<TvGuideBlock, T> shape)
    {
        try
        {
            return Results.Ok(shape(await guide.GetAsync(from, to, ct)));
        }
        catch (Exception ex) when (ex is TvGuideUnavailableException or HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            return Results.Json(new { error = "The TV listings aren't available right now. Try again in a few minutes." }, statusCode: 503);
        }
    }

    private static ChannelView View(TvChannel c) => new(c.Id, c.Number, c.CallSign, c.Network);
    private static AiringView View(TvAiring a) => new(a.ChannelId, a.Start, a.End, a.Title, a.Episode, a.Year, a.IsNew, a.IsLive);
}

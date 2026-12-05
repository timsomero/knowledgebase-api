namespace KnowledgeBase.Api.Tv;

// One station in the guide, e.g. 7.1 WXYZ (ABC). Number is the virtual channel you tune on the TV;
// "7.1" is the main HD channel and "7.2", "7.3"... are its subchannels.
public record TvChannel(string Id, string Number, string CallSign, string? Network);

// One showing of a program. Times are UTC; the web app shows them in Detroit time.
public record TvAiring(
    string ChannelId,
    DateTimeOffset Start,
    DateTimeOffset End,
    string Title,
    string? Episode,
    int? Year,
    bool IsNew,
    bool IsLive);

public record TvGuideBlock(IReadOnlyList<TvChannel> Channels, IReadOnlyList<TvAiring> Airings);

// Where the listings come from: Gracenote's public TV listings site (GracenoteGuideSource) on Cloud Run,
// or made-up listings (SampleGuideSource) for local runs, which can't reach Gracenote from everywhere.
public interface ITvGuideSource
{
    // The listings for the hours starting at `start`.
    Task<TvGuideBlock> FetchAsync(DateTimeOffset start, int hours, CancellationToken cancellationToken);
}

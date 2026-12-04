using System.Text.RegularExpressions;

namespace KnowledgeBase.Api.Projects;

// The leadership report on the chosen projects, covering the last Days days: an overall Summary, then each
// project. Assisted is false when no assistant wrote it, so the text is put together from your notes as typed.
public record ProjectReport(
    DateOnly Date,
    int Days,
    string Summary,
    IReadOnlyList<ProjectReportItem> Projects,
    bool Assisted);

// BlockedReason is the project's own reason, word for word, while it is Blocked (empty otherwise).
public static class BlockedReasons
{
    public static string Of(Project p) => p.Health == ProjectHealth.Blocked ? p.BlockedReason ?? "" : "";
}

// One project in the report. GoalSuggested: the project has no goal, so the assistant suggested one from its
// notes. ExecutiveUpdate is copied from the project exactly as written; it is never sent to the assistant or
// rewritten. Summary is a line or two from the project's notes, only when it has no executive update (empty
// when it has no notes either). Next is the next steps and risks taken from the notes, one per line (empty
// without notes). Progress came from the activity log in older saved reports; new reports leave it empty.
public record ProjectReportItem(
    Guid Id,
    string Name,
    string Category,
    ProjectHealth Health,
    DateOnly? TargetDate,
    string Goal,
    bool GoalSuggested,
    string Progress,
    string Next,
    string ExecutiveUpdate = "",
    string BlockedReason = "",
    string Summary = "");

public interface IProjectReporter
{
    // Null when the assistant can't be reached or gives no usable answer. The projects come in the
    // order they appear in the report.
    Task<ProjectReport?> WriteAsync(IReadOnlyList<Project> projects, DateOnly today, int days, CancellationToken cancellationToken);
}

// Used without ANTHROPIC_API_KEY (local runs, or before the key is set): the report is put together from
// the projects as typed. The summary is the notes' first sentence or two, and the next steps and risks are
// the notes' sentences that talk about what comes next or what could go wrong.
public partial class PlainProjectReporter : IProjectReporter
{
    public Task<ProjectReport?> WriteAsync(IReadOnlyList<Project> projects, DateOnly today, int days, CancellationToken cancellationToken)
    {
        var items = projects.Select(p =>
        {
            var sentences = Sentences(p.Notes);
            var executive = p.ExecutiveUpdate ?? "";
            var summary = executive.Trim().Length > 0 ? "" : string.Join(" ", sentences.Take(2));
            var next = string.Join("\n", sentences.Where(s => NextOrRisk().IsMatch(s)));
            return new ProjectReportItem(p.Id, p.Name, p.Category, p.Health, p.TargetDate, p.Goal ?? "", GoalSuggested: false,
                Progress: "", next, executive, BlockedReasons.Of(p), summary);
        }).ToList();

        return Task.FromResult<ProjectReport?>(new ProjectReport(today, days, ReportCounts.Sentence(projects), items, Assisted: false));
    }

    // The notes as sentences (or lines, when written as lines), without bullet marks.
    private static List<string> Sentences(string? notes) =>
        (notes ?? "").Split('\n')
            .Select(l => l.Trim().TrimStart('•', '-', '*').Trim())
            .Where(l => l.Length > 0)
            .SelectMany(l => SentenceBreak().Split(l))
            .Select(s => s.Trim())
            .Where(s => s.Length > 0)
            .ToList();

    [GeneratedRegex(@"(?<=[.!?])\s+(?=[A-Z0-9""“(])")]
    private static partial Regex SentenceBreak();

    [GeneratedRegex(@"\b(next|then|plan|planned|will|need|needs|waiting|pending|risk|risks|concern|issue|blocker|blocked|delay|todo|to do|follow up|by \w+day)\b", RegexOptions.IgnoreCase)]
    private static partial Regex NextOrRisk();
}

public static class ReportCounts
{
    // "5 projects: 3 on track, 1 needs attention, 1 blocked."
    public static string Sentence(IReadOnlyList<Project> projects)
    {
        var counts = string.Join(", ", new[]
        {
            (ProjectHealth.OnTrack, "on track"),
            (ProjectHealth.NeedsAttention, projects.Count(p => p.Health == ProjectHealth.NeedsAttention) == 1 ? "needs attention" : "need attention"),
            (ProjectHealth.Blocked, "blocked"),
        }.Select(h => (Count: projects.Count(p => p.Health == h.Item1), Label: h.Item2)).Where(h => h.Count > 0).Select(h => $"{h.Count} {h.Label}"));
        return $"{projects.Count} {(projects.Count == 1 ? "project" : "projects")}: {counts}.";
    }
}

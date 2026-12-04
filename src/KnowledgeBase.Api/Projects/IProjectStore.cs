namespace KnowledgeBase.Api.Projects;

// Serialized in snake_case: "small", "medium", "large". Only sets the order on the board (bigger first).
public enum ProjectSize { Small, Medium, Large }

// Serialized "on_track", "needs_attention", "blocked".
public enum ProjectHealth { OnTrack, NeedsAttention, Blocked }

// A long-running work project on the Projects board. Goal is what it is for, in a sentence (it heads the
// project in the leadership report); ExecutiveUpdate is your own wording for the executives' slide, which
// the report copies word for word and never rewrites; Notes hold the standing details (scope, contacts, links); Log is its dated activity, oldest first. The board
// fades a project with no update (an edit or a line in its log) for two weeks. ArchivedAt is set while the project is archived: it is off
// the board, the leadership report and the assistant, but keeps everything and can be restored.
// BlockedReason says what a blocked project is waiting on; it shows (and goes in the report) only while the
// project is Blocked, and is kept if the health changes so it comes back if the project is blocked again.
// Links holds links and references, kept apart from the notes (web addresses in it show as links).
public record Project(
    Guid Id,
    string Name,
    string Category,
    ProjectSize Size,
    ProjectHealth Health,
    DateOnly? TargetDate,
    string? Notes,
    string? Goal,
    string? ExecutiveUpdate,
    IReadOnlyList<ProjectLogEntry> Log,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    DateTimeOffset? ArchivedAt = null,
    string? BlockedReason = null,
    string? Links = null);

// One line of a project's activity: something you wrote, or (Auto) a change the app recorded, like
// "Health: On track → Blocked".
public record ProjectLogEntry(Guid Id, DateTimeOffset At, string Text, bool Auto);

public static class ProjectActivity
{
    // When the project was last updated: an edit or a line in its log (the board's "Updated" square).
    public static DateTimeOffset LastUpdated(Project p) =>
        p.Log.Select(e => e.At).Append(p.UpdatedAt).Append(p.CreatedAt).Max();

    public static int DaysSinceUpdated(Project p, DateTimeOffset now) => (int)(now - LastUpdated(p)).TotalDays;
}

public interface IProjectStore
{
    Task<IReadOnlyList<Project>> ListAsync();
    Task<Project?> GetAsync(Guid id);
    Task AddAsync(Project project);
    // Saves every field except Log, which only changes through the two methods below, so an edit never
    // undoes a log entry added at the same moment.
    Task UpdateAsync(Project project);
    // False when the project doesn't exist.
    Task<bool> AddLogAsync(Guid projectId, ProjectLogEntry entry);
    Task<bool> RemoveLogAsync(Guid projectId, Guid entryId);
    Task<bool> DeleteAsync(Guid id);
}

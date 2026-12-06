namespace KnowledgeBase.Api;

// Which site this service is (APP_MODE). The same app is deployed twice, sharing one database:
//  - Personal (the default): tasks, notes, ideas, workouts, the assistant, the TV guide and the sports ticker.
//    It has no projects and no leadership reports.
//  - Projects: the work projects board, the leadership report, saved reports, and its own Settings (its own list
//    of work categories). Nothing personal exists there: those endpoints aren't mapped, so they answer 404.
// Each site is its own address, so its sign-in cookie never works on the other one.
public enum SiteMode { Personal, Projects }

public static class SiteModes
{
    public static SiteMode Parse(string? value) => value?.Trim().ToLowerInvariant() switch
    {
        null or "" or "personal" => SiteMode.Personal,
        "projects" => SiteMode.Projects,
        _ => throw new InvalidOperationException($"APP_MODE must be \"personal\" or \"projects\", not \"{value}\"."),
    };

    public static string Name(this SiteMode site) => site == SiteMode.Projects ? "projects" : "personal";
}

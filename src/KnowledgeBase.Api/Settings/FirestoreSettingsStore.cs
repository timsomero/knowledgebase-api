using Google.Cloud.Firestore;

namespace KnowledgeBase.Api.Settings;

// Keeps each site's Settings in its own document (see SiteMode): "settings/default" for the personal app,
// "settings/projects" for the projects site. Until the projects site saves its own, it starts from a copy
// of the personal app's work categories, so nothing has to be copied by hand.
public class FirestoreSettingsStore(FirestoreDb db, SiteMode site) : ISettingsStore
{
    private DocumentReference Doc => db.Collection("settings").Document(site == SiteMode.Projects ? "projects" : "default");
    private DocumentReference StartFrom => db.Collection("settings").Document("default");

    public async Task<AppSettings> GetAsync()
    {
        if (await ReadAsync(Doc) is { } settings)
            return settings;
        return site == SiteMode.Projects && await ReadAsync(StartFrom) is { } copy ? copy : AppSettings.Default;
    }

    private static async Task<AppSettings?> ReadAsync(DocumentReference doc)
    {
        var snapshot = await doc.GetSnapshotAsync();
        return snapshot.Exists && snapshot.TryGetValue<List<string>>("workCategories", out var categories)
            ? new AppSettings(categories)
            : null;
    }

    public Task SaveAsync(AppSettings settings) => Doc.SetAsync(new Dictionary<string, object>
    {
        ["workCategories"] = settings.WorkCategories.ToList(),
    });
}

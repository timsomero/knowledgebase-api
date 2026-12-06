using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace KnowledgeBase.Api.Tests;

// The app as one of its two sites (APP_MODE), with in-memory storage and no sign-in, as in local runs.
public class SiteFactory(string mode) : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("APP_MODE", mode);
        builder.UseSetting("FIRESTORE_PROJECT_ID", "");
        builder.UseSetting("ALLOWED_EMAILS", "");
        builder.UseSetting("ANTHROPIC_API_KEY", "");
        builder.UseSetting("TV_GUIDE_SOURCE", "sample");
        builder.UseSetting("SPORTS_SOURCE", "sample");
    }
}

public class PersonalSite() : SiteFactory("personal");
public class ProjectsSite() : SiteFactory("projects");

using System.Security.Claims;
using Anthropic;
using System.Text.Json;
using System.Text.Json.Serialization;
using Google.Cloud.Firestore;
using Google.Cloud.Storage.V1;
using KnowledgeBase.Api;
using KnowledgeBase.Api.Assistant;
using KnowledgeBase.Api.Auth;
using KnowledgeBase.Api.Ideas;
using KnowledgeBase.Api.Notes;
using KnowledgeBase.Api.Photos;
using KnowledgeBase.Api.Projects;
using KnowledgeBase.Api.Reports;
using KnowledgeBase.Api.Settings;
using KnowledgeBase.Api.Sports;
using KnowledgeBase.Api.Tasks;
using KnowledgeBase.Api.Tv;
using KnowledgeBase.Api.Workouts;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;

var builder = WebApplication.CreateBuilder(args);

// Cloud Run tells the container which port to listen on via $PORT (defaults to 8080).
var port = Environment.GetEnvironmentVariable("PORT") ?? "8080";
builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// Personal app or projects site (see SiteMode.cs); APP_MODE=projects for the projects site.
var site = SiteModes.Parse(builder.Configuration["APP_MODE"]);

// Use Firestore when a project is configured (Cloud Run); otherwise keep notes in memory (local dev).
var firestoreProject = builder.Configuration["FIRESTORE_PROJECT_ID"];
if (!string.IsNullOrWhiteSpace(firestoreProject))
{
    builder.Services.AddSingleton(_ => FirestoreDb.Create(firestoreProject));
    builder.Services.AddSingleton<INoteStore, FirestoreNoteStore>();
    builder.Services.AddSingleton<ITaskStore, FirestoreTaskStore>();
    builder.Services.AddSingleton<IWorkoutStore, FirestoreWorkoutStore>();
    builder.Services.AddSingleton<IWorkoutConfigStore, FirestoreWorkoutConfigStore>();
    builder.Services.AddSingleton<ISettingsStore>(sp => new FirestoreSettingsStore(sp.GetRequiredService<FirestoreDb>(), site));
    builder.Services.AddSingleton<IProjectStore, FirestoreProjectStore>();
    builder.Services.AddSingleton<IReportStore, FirestoreReportStore>();
    builder.Services.AddSingleton<IIdeaStore, FirestoreIdeaStore>();
    builder.Services.AddSingleton<IAssistantStore, FirestoreAssistantStore>();
    builder.Services.AddOptions<KeyManagementOptions>()
        .Configure<FirestoreDb>((options, db) => options.XmlRepository = new FirestoreXmlRepository(db));
}
else
{
    builder.Services.AddSingleton<INoteStore, InMemoryNoteStore>();
    builder.Services.AddSingleton<ITaskStore, InMemoryTaskStore>();
    builder.Services.AddSingleton<IWorkoutStore, InMemoryWorkoutStore>();
    builder.Services.AddSingleton<IWorkoutConfigStore, InMemoryWorkoutConfigStore>();
    builder.Services.AddSingleton<ISettingsStore, InMemorySettingsStore>();
    builder.Services.AddSingleton<IProjectStore, InMemoryProjectStore>();
    builder.Services.AddSingleton<IReportStore, InMemoryReportStore>();
    builder.Services.AddSingleton<IIdeaStore, InMemoryIdeaStore>();
    builder.Services.AddSingleton<IAssistantStore, InMemoryAssistantStore>();
}

// Task photos go to a private Cloud Storage bucket (PHOTO_BUCKET, see setup-photos.sh). Without it, photos
// are off on Cloud Run; local in-memory runs keep them in memory.
var photoBucket = builder.Configuration["PHOTO_BUCKET"];
if (!string.IsNullOrWhiteSpace(photoBucket))
    builder.Services.AddSingleton<IPhotoStore>(_ => new CloudStoragePhotoStore(StorageClient.Create(), photoBucket));
else if (string.IsNullOrWhiteSpace(firestoreProject))
    builder.Services.AddSingleton<IPhotoStore, InMemoryPhotoStore>();
else
    builder.Services.AddSingleton<IPhotoStore, DisabledPhotoStore>();

// Tidying up new tasks and notes, writing the leadership report and the Ask assistant (Assistant/) with Claude
// need ANTHROPIC_API_KEY (a Secret Manager secret on Cloud Run, see setup-assistant.sh). Without it tasks are
// saved as typed, the report is put together from the projects as typed and Ask is hidden; local in-memory
// runs get simple stand-ins for the tidy-up and for Ask.
var anthropicApiKey = builder.Configuration["ANTHROPIC_API_KEY"];
if (!string.IsNullOrWhiteSpace(anthropicApiKey))
{
    builder.Services.AddSingleton(_ => new AnthropicClient { ApiKey = anthropicApiKey });
    builder.Services.AddSingleton<ITaskAssistant, ClaudeTaskAssistant>();
    builder.Services.AddSingleton<IProjectReporter, ClaudeProjectReporter>();
    builder.Services.AddSingleton<INoteAssistant, ClaudeNoteAssistant>();
    builder.Services.AddSingleton<IAssistantPlanner, ClaudeAssistantPlanner>();
}
else
{
    if (string.IsNullOrWhiteSpace(firestoreProject))
        builder.Services.AddSingleton<ITaskAssistant, LocalTaskAssistant>();
    else
        builder.Services.AddSingleton<ITaskAssistant, DisabledTaskAssistant>();
    if (string.IsNullOrWhiteSpace(firestoreProject))
        builder.Services.AddSingleton<INoteAssistant, LocalNoteAssistant>();
    else
        builder.Services.AddSingleton<INoteAssistant, DisabledNoteAssistant>();
    builder.Services.AddSingleton<IProjectReporter, PlainProjectReporter>();
    if (string.IsNullOrWhiteSpace(firestoreProject))
        builder.Services.AddSingleton<IAssistantPlanner, LocalAssistantPlanner>();
    else
        builder.Services.AddSingleton<IAssistantPlanner, DisabledAssistantPlanner>();
}

// TV guide listings (Tv/): Gracenote's free listings for the antenna lineup at TV_GUIDE_ZIP (downtown Detroit
// by default) on Cloud Run; made-up listings for local in-memory runs. TV_GUIDE_SOURCE=gracenote or sample
// picks one explicitly.
var tvSource = builder.Configuration["TV_GUIDE_SOURCE"]
    ?? (string.IsNullOrWhiteSpace(firestoreProject) ? "sample" : "gracenote");
if (tvSource.Equals("gracenote", StringComparison.OrdinalIgnoreCase))
{
    var tvZip = builder.Configuration["TV_GUIDE_ZIP"] is { Length: > 0 } zip ? zip.Trim() : "48226";
    builder.Services.AddHttpClient(GracenoteGuideSource.ClientName, http =>
    {
        // The listings site answers browsers, so ask like one.
        http.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (X11; Linux x86_64; rv:109.0) Gecko/20100101 Firefox/115.0");
        http.DefaultRequestHeaders.Accept.ParseAdd("application/json");
        http.Timeout = TimeSpan.FromSeconds(20);
    });
    builder.Services.AddSingleton<ITvGuideSource>(sp => new GracenoteGuideSource(sp.GetRequiredService<IHttpClientFactory>(), tvZip));
}
else
{
    builder.Services.AddSingleton<ITvGuideSource, SampleGuideSource>();
}
// TV_GUIDE_CHANNELS (comma-separated, e.g. "2.1,4.1,7.1") picks the channels shown; "all" shows every one.
var tvChannels = builder.Configuration["TV_GUIDE_CHANNELS"] is { Length: > 0 } list
    ? (list.Trim().Equals("all", StringComparison.OrdinalIgnoreCase) ? []
        : list.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
    : TvGuideService.DefaultChannels;
builder.Services.AddSingleton(sp => new TvGuideService(
    sp.GetRequiredService<ITvGuideSource>(), sp.GetRequiredService<ILogger<TvGuideService>>(), tvChannels));

// Detroit score ticker (Sports/): the Pistons', Red Wings' and Lions' schedules from ESPN's public scoreboard
// data on Cloud Run; made-up games for local in-memory runs. SPORTS_SOURCE=espn or sample picks one explicitly.
var sportsSource = builder.Configuration["SPORTS_SOURCE"]
    ?? (string.IsNullOrWhiteSpace(firestoreProject) ? "sample" : "espn");
if (sportsSource.Equals("espn", StringComparison.OrdinalIgnoreCase))
{
    builder.Services.AddHttpClient(EspnSportsSource.ClientName, http =>
    {
        http.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (X11; Linux x86_64; rv:109.0) Gecko/20100101 Firefox/115.0");
        http.DefaultRequestHeaders.Accept.ParseAdd("application/json");
        http.Timeout = TimeSpan.FromSeconds(15);
    });
    builder.Services.AddSingleton<ISportsSource, EspnSportsSource>();
}
else
{
    builder.Services.AddSingleton<ISportsSource, SampleSportsSource>();
}
builder.Services.AddSingleton<SportsService>();

// Sign-in: the service is public, so the API (/notes, /tasks, /workouts...) needs a signed-in user whose (verified)
// email is in ALLOWED_EMAILS (comma-separated). That is either:
//  - a session cookie, which the web app gets once by posting a Google ID token to /session.
//    It lasts 30 days and is renewed while the app is used, so Google's 1-hour token
//    lifetime doesn't sign you out; or
//  - a Google ID token on every request, from the web app's OAuth client (GOOGLE_CLIENT_ID)
//    or from `gcloud auth print-identity-token` (command-line use).
const string GcloudClientId = "32555940559.apps.googleusercontent.com";
var googleClientId = builder.Configuration["GOOGLE_CLIENT_ID"];
var allowedEmails = (builder.Configuration["ALLOWED_EMAILS"] ?? "")
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .ToHashSet(StringComparer.OrdinalIgnoreCase);
var authEnabled = allowedEmails.Count > 0;

// Without an allowlist anyone could read the data, which is only acceptable for in-memory local dev.
if (!authEnabled && !string.IsNullOrWhiteSpace(firestoreProject))
    throw new InvalidOperationException("ALLOWED_EMAILS must be set when FIRESTORE_PROJECT_ID is set.");

if (authEnabled)
{
    builder.Services.AddDataProtection().SetApplicationName("knowledgebase-api");

    builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
        .AddCookie(options =>
        {
            options.Cookie.Name = "kb_session";
            options.Cookie.HttpOnly = true;
            options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.ExpireTimeSpan = TimeSpan.FromDays(30);
            options.SlidingExpiration = true;
            // This is an API: answer 401/403 instead of redirecting to a login page.
            options.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
            options.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
        })
        .AddJwtBearer(options =>
        {
            options.Authority = "https://accounts.google.com";
            options.MapInboundClaims = false;
            options.TokenValidationParameters.ValidIssuers = ["https://accounts.google.com", "accounts.google.com"];
            options.TokenValidationParameters.ValidAudiences =
                new[] { googleClientId, GcloudClientId }.Where(a => !string.IsNullOrWhiteSpace(a)).Cast<string>().ToList();
        });

    void RequireAllowedEmail(AuthorizationPolicyBuilder policy) => policy
        .RequireAuthenticatedUser()
        .RequireClaim("email_verified", "true")
        .RequireAssertion(ctx => ctx.User.FindFirst("email")?.Value is { } email && allowedEmails.Contains(email));

    builder.Services.AddAuthorizationBuilder()
        // The API: session cookie or Google ID token.
        .AddPolicy("owner", policy => RequireAllowedEmail(policy
            .AddAuthenticationSchemes(CookieAuthenticationDefaults.AuthenticationScheme, JwtBearerDefaults.AuthenticationScheme)))
        // Starting a session: Google ID token only.
        .AddPolicy("google", policy => RequireAllowedEmail(policy
            .AddAuthenticationSchemes(JwtBearerDefaults.AuthenticationScheme)));
}

// Enums go over the wire as snake_case strings, e.g. "in_progress".
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower)));

var app = builder.Build();

// The web app (wwwroot) is served at "/".
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    // Browsers check for a newer file on every load (a cheap 304 when unchanged), so a deploy
    // reaches phones right away instead of whenever a cached copy happens to expire.
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache",
});

if (authEnabled)
{
    app.UseAuthentication();
    app.UseAuthorization();
}

var storage = string.IsNullOrWhiteSpace(firestoreProject) ? "in-memory" : "firestore";
var assistant = app.Services.GetRequiredService<ITaskAssistant>().Enabled;
var photos = app.Services.GetRequiredService<IPhotoStore>().Enabled;
var ask = app.Services.GetRequiredService<IAssistantPlanner>().Enabled;

// Stamped into the image by the deploy (see Dockerfile); "dev" for local runs.
var version = new
{
    build = Environment.GetEnvironmentVariable("APP_BUILD") ?? "dev",
    commit = Environment.GetEnvironmentVariable("APP_COMMIT") ?? "local",
    builtAt = Environment.GetEnvironmentVariable("APP_BUILT_AT") is { Length: > 0 } builtAt ? builtAt : null,
};

// The projects site has no assistant, photos or Ask.
if (site == SiteMode.Projects)
    assistant = ask = photos = false;
var siteName = site.Name();

app.MapGet("/info", () => Results.Ok(new { service = "KnowledgeBase API", status = "running", site = siteName, storage, authEnabled, assistant, ask, photos, version }));

app.MapGet("/health", () => Results.Ok(new { status = "healthy", time = DateTimeOffset.UtcNow }));

// Lets the web app know which Google OAuth client to sign in with, whether new tasks get tidied up,
// and whether photos can be attached. It also says whether the browser's session cookie is still good,
// so the app needn't wait for a separate GET /session before loading tasks.
app.MapGet("/config", async (HttpContext ctx) =>
{
    var signedIn = !authEnabled
        || (await ctx.RequestServices.GetRequiredService<IAuthorizationService>().AuthorizeAsync(ctx.User, "owner")).Succeeded;
    var user = authEnabled && signedIn ? SignedInUser(ctx.User) : null;
    return Results.Ok(new { site = siteName, authEnabled, googleClientId, assistant, ask, photos, signedIn, user, version });
});

// Who is signed in, for the photo (or initial) at the top right. Sessions started before the name and
// photo were kept have only the email.
static object SignedInUser(ClaimsPrincipal user) => new
{
    email = user.FindFirst("email")?.Value,
    name = user.FindFirst("name")?.Value,
    picture = user.FindFirst("picture")?.Value,
};

if (authEnabled)
{
    // Exchanges a Google ID token (Authorization: Bearer ...) for a session cookie.
    app.MapPost("/session", async (HttpContext ctx) =>
    {
        var email = ctx.User.FindFirst("email")!.Value;
        List<Claim> claims = [new Claim("email", email), new Claim("email_verified", "true")];
        // Google's token also carries the account's name and photo; keep them for the header.
        foreach (var type in new[] { "name", "picture" })
            if (ctx.User.FindFirst(type)?.Value is { Length: > 0 } value)
                claims.Add(new Claim(type, value));
        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        await ctx.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            new ClaimsPrincipal(identity),
            new AuthenticationProperties { IsPersistent = true });
        return Results.Ok(SignedInUser(new ClaimsPrincipal(identity)));
    }).RequireAuthorization("google");

    app.MapGet("/session", (HttpContext ctx) => Results.Ok(new { email = ctx.User.FindFirst("email")?.Value }))
        .RequireAuthorization("owner");

    app.MapDelete("/session", async (HttpContext ctx) =>
    {
        await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Results.NoContent();
    });
}

var api = app.MapGroup("");
if (authEnabled)
    api.RequireAuthorization("owner");

// Each site maps only its own endpoints, so the other site's are simply not there (404), whatever the web
// app shows. Settings exist on both, each with its own document.
api.MapSettingsEndpoints();
if (site == SiteMode.Projects)
{
    api.MapProjectEndpoints();
    api.MapReportEndpoints();
}
else
{
    api.MapNoteEndpoints();
    api.MapTaskEndpoints();
    api.MapTaskPhotoEndpoints();
    api.MapWorkoutEndpoints();
    api.MapIdeaEndpoints();
    api.MapAssistantEndpoints();
    api.MapTvEndpoints();
    api.MapSportsEndpoints();
}

app.Run();

// Lets the tests start the app (WebApplicationFactory<Program>).
public partial class Program;


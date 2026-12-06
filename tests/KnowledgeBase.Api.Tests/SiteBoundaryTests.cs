using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace KnowledgeBase.Api.Tests;

// Each site only has its own endpoints: the other site's answer 404, whatever the web app shows.
public class ProjectsSiteTests(ProjectsSite site) : IClassFixture<ProjectsSite>
{
    private readonly HttpClient _client = site.CreateClient();
    private static readonly string Id = Guid.NewGuid().ToString();

    public static TheoryData<string, string> PersonalEndpoints => new()
    {
        { "GET", "/tasks" },
        { "POST", "/tasks" },
        { "GET", $"/tasks/{Id}" },
        { "PATCH", $"/tasks/{Id}" },
        { "GET", $"/tasks/{Id}/photos/{Id}" },
        { "GET", "/notes" },
        { "POST", "/notes" },
        { "GET", $"/notes/{Id}" },
        { "GET", "/ideas" },
        { "GET", "/workouts" },
        { "GET", "/workouts/streak" },
        { "GET", "/workout-config" },
        { "GET", "/assistant/batches" },
        { "POST", "/assistant/plan" },
        { "DELETE", "/assistant/history" },
        { "GET", "/tv/now" },
        { "GET", "/sports/ticker" },
    };

    [Theory]
    [MemberData(nameof(PersonalEndpoints))]
    public async Task Personal_endpoints_are_not_there(string method, string path)
    {
        var request = new HttpRequestMessage(new HttpMethod(method), path);
        if (method is "POST" or "PATCH")
            request.Content = JsonContent.Create(new { title = "x", text = "x", message = "x" });
        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData("/projects")]
    [InlineData("/reports")]
    [InlineData("/settings")]
    public async Task Its_own_endpoints_work(string path) =>
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync(path)).StatusCode);

    [Fact]
    public async Task Config_says_projects_with_no_assistant_or_photos()
    {
        var config = await _client.GetFromJsonAsync<JsonElement>("/config");
        Assert.Equal("projects", config.GetProperty("site").GetString());
        Assert.False(config.GetProperty("assistant").GetBoolean());
        Assert.False(config.GetProperty("ask").GetBoolean());
        Assert.False(config.GetProperty("photos").GetBoolean());
    }

    [Fact]
    public async Task Projects_can_be_added_and_read()
    {
        var created = await _client.PostAsJsonAsync("/projects", new { name = "DR failover", category = "Resiliency" });
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var project = await created.Content.ReadFromJsonAsync<JsonElement>();
        var read = await _client.GetAsync($"/projects/{project.GetProperty("id").GetString()}");
        Assert.Equal(HttpStatusCode.OK, read.StatusCode);
    }
}

public class PersonalSiteTests(PersonalSite site) : IClassFixture<PersonalSite>
{
    private readonly HttpClient _client = site.CreateClient();
    private static readonly string Id = Guid.NewGuid().ToString();

    public static TheoryData<string, string> ProjectEndpoints => new()
    {
        { "GET", "/projects" },
        { "POST", "/projects" },
        { "GET", $"/projects/{Id}" },
        { "PATCH", $"/projects/{Id}" },
        { "DELETE", $"/projects/{Id}" },
        { "POST", $"/projects/{Id}/log" },
        { "POST", $"/projects/{Id}/archive" },
        { "POST", "/projects/report" },
        { "GET", "/reports" },
        { "POST", "/reports" },
        { "POST", "/reports/docx" },
        { "GET", $"/reports/{Id}" },
        { "DELETE", "/reports" },
    };

    [Theory]
    [MemberData(nameof(ProjectEndpoints))]
    public async Task Project_endpoints_are_not_there(string method, string path)
    {
        var request = new HttpRequestMessage(new HttpMethod(method), path);
        if (method is "POST" or "PATCH")
            request.Content = JsonContent.Create(new { name = "x", category = "x", text = "x", days = 7 });
        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Theory]
    [InlineData("/tasks")]
    [InlineData("/notes")]
    [InlineData("/ideas")]
    [InlineData("/workouts")]
    [InlineData("/settings")]
    [InlineData("/assistant/batches")]
    public async Task Its_own_endpoints_work(string path) =>
        Assert.Equal(HttpStatusCode.OK, (await _client.GetAsync(path)).StatusCode);

    [Fact]
    public async Task Config_says_personal()
    {
        var config = await _client.GetFromJsonAsync<JsonElement>("/config");
        Assert.Equal("personal", config.GetProperty("site").GetString());
    }

    // The assistant has no project tools any more: a project update it used to draft now drafts nothing.
    [Fact]
    public async Task Assistant_drafts_no_project_changes()
    {
        var response = await _client.PostAsJsonAsync("/assistant/plan", new { message = "On DR failover, we met today and moved the test to December 3" });
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var plan = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Empty(plan.GetProperty("changes").EnumerateArray());
    }
}

public class SiteModeTests
{
    [Theory]
    [InlineData(null, SiteMode.Personal)]
    [InlineData("", SiteMode.Personal)]
    [InlineData("personal", SiteMode.Personal)]
    [InlineData(" Projects ", SiteMode.Projects)]
    public void Parses_the_mode(string? value, SiteMode expected) => Assert.Equal(expected, SiteModes.Parse(value));

    [Fact]
    public void Refuses_an_unknown_mode() => Assert.Throws<InvalidOperationException>(() => SiteModes.Parse("work"));
}

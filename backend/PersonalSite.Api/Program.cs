using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;
using PersonalSite.Api.Endpoints;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy
            .AllowAnyHeader()
            .AllowAnyMethod()
            .SetIsOriginAllowed(_ => true)
            .AllowCredentials());
});

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseCors();

// 本地调试时同时托管 site/ 下的静态站点页面（主页、/christmas/ 等）
var siteRoot = Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "..", "site"));
if (File.Exists(Path.Combine(siteRoot, "index.html")))
{
    app.Use(async (context, next) =>
    {
        if (string.Equals(context.Request.Path.Value, "/christmas", StringComparison.OrdinalIgnoreCase))
        {
            context.Response.Redirect($"/christmas/{context.Request.QueryString}", permanent: false);
            return;
        }
        await next();
    });

    var contentTypeProvider = new FileExtensionContentTypeProvider();
    contentTypeProvider.Mappings[".task"] = "application/octet-stream";
    contentTypeProvider.Mappings[".wasm"] = "application/wasm";
    contentTypeProvider.Mappings[".mjs"] = "application/javascript";

    var fileProvider = new PhysicalFileProvider(siteRoot);
    app.UseDefaultFiles(new DefaultFilesOptions
    {
        FileProvider = fileProvider
    });
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = fileProvider,
        ContentTypeProvider = contentTypeProvider
    });
}

app.MapGet("/health", () => Results.Ok(new { status = "ok" }))
   .WithName("Health")
   .WithTags("System");

app.MapContactEndpoints();

app.Run();

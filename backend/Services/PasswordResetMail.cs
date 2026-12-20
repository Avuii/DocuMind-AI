using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Threading.Channels;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Caching.Memory;

namespace DocuMind.Services;

public sealed class PasswordResetMail(
    IConfiguration config, IHostEnvironment environment, IServiceScopeFactory scopes,
    IMemoryCache cache, ILogger<PasswordResetMail> logger) : BackgroundService
{
    private readonly Channel<string> requests = Channel.CreateBounded<string>(50);
    private readonly string? host = config["Smtp:Host"];
    private readonly string? from = config["Smtp:From"];
    private readonly int port = int.TryParse(config["Smtp:Port"], out var value) ? value : 587;
    private readonly string? username = config["Smtp:Username"];
    private readonly string? password = config["Smtp:Password"];
    private record Challenge(byte[] Digest, string Stamp);

    public bool LocalPickup => environment.IsDevelopment() && config.GetValue<bool>("Recovery:LocalPickup")
        && string.IsNullOrWhiteSpace(host) && Directory.Exists("/run/documind-codes");

    public bool Configured => LocalPickup || !string.IsNullOrWhiteSpace(host) && port is > 0 and <= 65535
        && MailAddress.TryCreate(from, out _)
        && string.IsNullOrEmpty(username) == string.IsNullOrEmpty(password);

    // Queue before looking up the user so SMTP latency cannot disclose account existence.
    public bool TryQueue(string email) => requests.Writer.TryWrite(email);

    public bool Matches(IdentityUser user, string code) =>
        cache.TryGetValue<Challenge>(("reset", user.Id), out var challenge)
        && challenge != null && challenge.Stamp == user.SecurityStamp
        && CryptographicOperations.FixedTimeEquals(challenge.Digest, Digest(code));

    private static byte[] Digest(string code) =>
        SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(code));

    private static string PickupPath(IdentityUser user) =>
        Path.Combine("/run/documind-codes", Convert.ToHexString(Digest(user.NormalizedEmail!)));

    public void Invalidate(IdentityUser user)
    {
        cache.Remove(("reset", user.Id));
        cache.Remove(("sent", user.Id));
        if (LocalPickup)
        {
            try { File.Delete(PickupPath(user)); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                logger.LogWarning("Could not remove expired local reset code");
            }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var email in requests.Reader.ReadAllAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopes.CreateAsyncScope();
                var users = scope.ServiceProvider.GetRequiredService<UserManager<IdentityUser>>();
                var user = await users.FindByEmailAsync(email);
                if (user?.Email == null || user.SecurityStamp == null ||
                    cache.TryGetValue(("sent", user.Id), out _)) continue;

                var code = Convert.ToHexString(RandomNumberGenerator.GetBytes(8));
                if (LocalPickup)
                {
                    var path = PickupPath(user);
                    await File.WriteAllTextAsync(path, code, stoppingToken);
                }
                else
                    await SendEmailAsync(user.Email, code, stoppingToken);

                cache.Set(("reset", user.Id), new Challenge(Digest(code), user.SecurityStamp), TimeSpan.FromMinutes(15));
                cache.Set(("sent", user.Id), true, TimeSpan.FromMinutes(1));
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogError("Password reset delivery failed ({Type}, SMTP {Status})",
                    ex.GetType().Name, (ex as SmtpException)?.StatusCode);
            }
        }
    }

    private async Task SendEmailAsync(string email, string code, CancellationToken stoppingToken)
    {
        using var message = new MailMessage(new MailAddress(from!), new MailAddress(email))
        {
            Subject = "DocuMind AI – reset hasła / password reset",
            Body = $"DocuMind AI\r\n\r\n{code}\r\n\r\n" +
                "Kod resetowania hasła jest ważny 15 minut. Jeśli nie prosisz o reset, zignoruj wiadomość.\r\n" +
                "This password reset code expires in 15 minutes. Ignore this email if you did not request it."
        };
        using var client = new SmtpClient(host!, port)
        {
            EnableSsl = !(environment.IsDevelopment() && host == "127.0.0.1" && string.IsNullOrEmpty(username))
        };
        if (!string.IsNullOrEmpty(username))
            client.Credentials = new NetworkCredential(username, password);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(15));
        await client.SendMailAsync(message, timeout.Token);
    }
}

// Helper do CIOT: gera o IdOperacaoTransporte com a DLL oficial da ANTT.
//
// Só isso: recebe o CNPJ da transportadora e devolve o código de 12 dígitos.
// Não guarda nada, não usa certificado e não declara a operação — a declaração
// (com o certificado ICP-Brasil do cliente) continua no backend Node.
//
// Variáveis de ambiente:
//   CIOT_AMBIENTE       homologacao | producao (obrigatória)
//   CIOT_HELPER_TOKEN   segredo compartilhado com o backend (obrigatória, >= 24 caracteres)
//   CIOT_DLL_PATH       caminho da GeradorCIOTShared.dll (padrão: dll/<ambiente>/GeradorCIOTShared.dll)
//   PORT                porta HTTP (padrão 8080)

using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

var ambiente = (Environment.GetEnvironmentVariable("CIOT_AMBIENTE") ?? "").Trim().ToLowerInvariant();
if (ambiente != "homologacao" && ambiente != "producao")
{
    Console.Error.WriteLine("CIOT_AMBIENTE deve ser 'homologacao' ou 'producao'.");
    return 1;
}

var token = (Environment.GetEnvironmentVariable("CIOT_HELPER_TOKEN") ?? "").Trim();
if (token.Length < 24)
{
    Console.Error.WriteLine("CIOT_HELPER_TOKEN é obrigatório e precisa ter pelo menos 24 caracteres.");
    return 1;
}

var dllPath = (Environment.GetEnvironmentVariable("CIOT_DLL_PATH") ?? "").Trim();
if (dllPath.Length == 0)
{
    dllPath = Path.Combine(AppContext.BaseDirectory, "dll", ambiente, "GeradorCIOTShared.dll");
}
if (!File.Exists(dllPath))
{
    Console.Error.WriteLine($"DLL da ANTT não encontrada em {dllPath}.");
    return 1;
}

var dllBytes = File.ReadAllBytes(dllPath);
var dllSha256 = Convert.ToHexString(SHA256.HashData(dllBytes)).ToLowerInvariant();

// Trava contra misturar ambientes: a DLL de homologação aponta para
// appservices-hml; a de produção, para a API de produção (api-ciot-prd).
var dllTexto = Encoding.Unicode.GetString(dllBytes);
var ambienteDaDll = dllTexto.Contains("appservices-hml", StringComparison.OrdinalIgnoreCase)
    ? "homologacao"
    : dllTexto.Contains("ciot-prd", StringComparison.OrdinalIgnoreCase) ? "producao" : null;
if (ambienteDaDll != ambiente)
{
    Console.Error.WriteLine(
        $"A DLL em {dllPath} é de '{ambienteDaDll ?? "ambiente desconhecido"}', mas CIOT_AMBIENTE={ambiente}. Não misture os ambientes.");
    return 1;
}

var gerador = GeradorAntt.Carregar(dllPath);
var builder = WebApplication.CreateBuilder(args);
builder.Logging.ClearProviders();
var port = Environment.GetEnvironmentVariable("PORT") ?? "8080";
builder.WebHost.UseUrls($"http://0.0.0.0:{port}");
var app = builder.Build();

Log($"Helper do CIOT no ar. ambiente={ambiente} dll={dllSha256[..12]} porta={port}");

app.MapGet("/health", () => Results.Ok(new { status = "ok", ambiente, dllSha256 }));

app.MapPost("/ciot/id", async (HttpRequest req, PedidoId? pedido) =>
{
    if (!TokenValido(req.Headers.Authorization.ToString(), token))
    {
        return Results.Json(new { erro = "Não autorizado." }, statusCode: 401);
    }

    var doc = Regex.Replace(pedido?.Cnpj ?? "", @"\D", "");
    if (doc.Length != 14 && doc.Length != 11)
    {
        return Results.Json(new { erro = "Informe o CNPJ (14 dígitos) ou CPF (11 dígitos) da transportadora." }, statusCode: 400);
    }

    var pedidoAmbiente = (pedido?.Ambiente ?? "").Trim().ToLowerInvariant();
    if (pedidoAmbiente.Length > 0 && pedidoAmbiente != ambiente)
    {
        return Results.Json(new { erro = $"Este helper atende '{ambiente}', não '{pedidoAmbiente}'." }, statusCode: 409);
    }

    var raiz = doc.Length == 14 ? doc[..8] + "******" : "***********";
    try
    {
        var id = await gerador.GerarAsync(doc, TimeSpan.FromSeconds(40));
        if (!Regex.IsMatch(id, @"^\d{12}$"))
        {
            Log($"ERRO ambiente={ambiente} cnpj={raiz} resposta={Resumo(id)}");
            return Results.Json(new { erro = "A ANTT não devolveu o código da operação.", detalhe = Resumo(id) }, statusCode: 502);
        }
        Log($"OK ambiente={ambiente} cnpj={raiz}");
        return Results.Ok(new { idOperacao = id, ambiente });
    }
    catch (TimeoutException)
    {
        Log($"ERRO ambiente={ambiente} cnpj={raiz} tempo esgotado");
        return Results.Json(new { erro = "A ANTT demorou para responder. Tente de novo." }, statusCode: 504);
    }
    catch (Exception ex)
    {
        var msg = (ex as TargetInvocationException)?.InnerException?.Message ?? ex.Message;
        Log($"ERRO ambiente={ambiente} cnpj={raiz} excecao={Resumo(msg)}");
        return Results.Json(new { erro = "Falha ao gerar o código da operação na ANTT.", detalhe = Resumo(msg) }, statusCode: 502);
    }
});

app.Run();
return 0;

static bool TokenValido(string header, string esperado)
{
    const string prefixo = "Bearer ";
    if (!header.StartsWith(prefixo, StringComparison.Ordinal)) return false;
    var recebido = Encoding.UTF8.GetBytes(header[prefixo.Length..].Trim());
    var certo = Encoding.UTF8.GetBytes(esperado);
    return recebido.Length == certo.Length && CryptographicOperations.FixedTimeEquals(recebido, certo);
}

static string Resumo(string? s)
{
    var t = (s ?? "").Replace('\n', ' ').Replace('\r', ' ').Trim();
    return t.Length > 200 ? t[..200] : t;
}

static void Log(string msg) => Console.WriteLine($"{DateTime.UtcNow:yyyy-MM-ddTHH:mm:ssZ} {msg}");

record PedidoId(string? Cnpj, string? Ambiente);

/// <summary>Chama GeradorCIOTService_v3.GerarCIOT da DLL oficial, uma chamada por vez.</summary>
sealed class GeradorAntt
{
    private readonly object _servico;
    private readonly MethodInfo _gerar;
    private readonly SemaphoreSlim _fila = new(1, 1);

    private GeradorAntt(object servico, MethodInfo gerar)
    {
        _servico = servico;
        _gerar = gerar;
    }

    public static GeradorAntt Carregar(string dllPath)
    {
        var asm = Assembly.LoadFrom(dllPath);
        var tipo = asm.GetType("GeradorCIOTShared.GeradorCIOTService_v3")
            ?? throw new InvalidOperationException("Classe GeradorCIOTService_v3 não encontrada na DLL da ANTT.");
        var metodo = tipo.GetMethod("GerarCIOT", new[] { typeof(string) })
            ?? throw new InvalidOperationException("Método GerarCIOT(string) não encontrado na DLL da ANTT.");
        return new GeradorAntt(Activator.CreateInstance(tipo)!, metodo);
    }

    public async Task<string> GerarAsync(string cpfCnpj, TimeSpan limite)
    {
        if (!await _fila.WaitAsync(limite)) throw new TimeoutException();
        try
        {
            var tarefa = Task.Run(() => (string?)_gerar.Invoke(_servico, new object[] { cpfCnpj }) ?? "");
            return (await tarefa.WaitAsync(limite)).Trim().Trim('"');
        }
        finally
        {
            _fila.Release();
        }
    }
}

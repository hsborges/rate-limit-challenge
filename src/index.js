import { cpf as cpfValidator } from "cpf-cnpj-validator";
import { POINTS, RateLimiter } from "./RateLimiter.js";

export { RateLimiter };

/**
 * Calcula um score fictício com base na soma ponderada dos dígitos do CPF.
 */
function calcularScore(cpf) {
  const soma = cpf
    .replace(/\D/g, "")
    .split("")
    .reduce((total, digito, i) => total + Number(digito) * (i + 1), 0);

  // Gera um score final entre 0 e 999
  return soma % 1000;
}

async function consultarScore(request, url, env) {
  const clientId = request.headers.get("client-id");
  if (!clientId) return new Response("Client ID is required", { status: 401 });

  const { allowed, remaining, msBeforeNext } =
    await env.RATE_LIMITER.getByName(clientId).consume();

  const responder = (status, body) =>
    Response.json(body, {
      status,
      headers: {
        "Retry-After": msBeforeNext / 1000,
        "X-RateLimit-Limit": POINTS,
        "X-RateLimit-Remaining": remaining,
        "X-RateLimit-Reset": Math.ceil((Date.now() + msBeforeNext) / 1000),
        "X-RateLimit-Reset-In": msBeforeNext,
      },
    });

  if (!allowed) return responder(429, { error: `Aguarde ${msBeforeNext}ms` });

  const cpf = url.searchParams.get("cpf");
  if (!cpf) return responder(400, { message: "CPF é obrigatório" });
  if (!cpfValidator.isValid(cpf))
    return responder(400, { message: "CPF inválido" });

  const formattedValue = cpfValidator.format(cpf);
  const score = calcularScore(formattedValue);

  return responder(200, {
    cpf: formattedValue,
    score,
    message: `O score de ${formattedValue} é ${score}`,
  });
}

export default {
  // /docs e /swagger.yaml são arquivos de public/, servidos sem passar por aqui
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" || request.method === "HEAD") {
      if (url.pathname === "/") return Response.redirect(new URL("/docs", url));
      if (/^\/api\/score\/?$/.test(url.pathname))
        return consultarScore(request, url, env);
    }

    return new Response("Not Found", { status: 404 });
  },
};

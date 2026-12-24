import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, clearApiCache, fetchNumericNumeric, fetchUnivariateNumeric } from "../api";

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  clearApiCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("un échec était attendu");
    },
    (e) => e as ApiError
  );

describe("envoi des valeurs", () => {
  it("transmet une colonne en float64, les manquantes en NaN", async () => {
    fetchMock.mockResolvedValue(json({ stats: {} }));
    await fetchUnivariateNumeric([1.5, null, -2], "k");
    const [, init] = fetchMock.mock.calls[0];
    expect([...new Float64Array(init.body)]).toEqual([1.5, NaN, -2]);
  });

  it("ne lance qu'une requête pour une même analyse, même demandée deux fois de suite", async () => {
    fetchMock.mockResolvedValue(json({ stats: {} }));
    const [a, b] = await Promise.all([
      fetchUnivariateNumeric([1], "k"),
      fetchUnivariateNumeric([1], "k"),
    ]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("échecs", () => {
  it("permet de réessayer après une coupure réseau", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const error = await failure(fetchUnivariateNumeric([1], "k"));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toContain("Connexion au serveur impossible");
    expect(error.retryable).toBe(true);

    fetchMock.mockResolvedValueOnce(json({ stats: { n: 1 } }));
    await expect(fetchUnivariateNumeric([1], "k")).resolves.toMatchObject({ stats: { n: 1 } });
  });

  it("affiche le motif donné par le moteur, jamais « [object Object] »", async () => {
    fetchMock.mockResolvedValueOnce(json({ detail: "motif du moteur" }, 422));
    const refused = await failure(fetchNumericNumeric([1], [1], "a"));
    expect(refused).toMatchObject({ message: "motif du moteur", retryable: false });

    fetchMock.mockResolvedValueOnce(json({ detail: [{ loc: ["body", "x"], msg: "…" }] }, 422));
    const invalid = await failure(fetchNumericNumeric([1], [1], "b"));
    expect(invalid.message).toBe("Le moteur statistique a refusé ces données.");
  });

  it("explique une session expirée sans faire croire que les données sont perdues", async () => {
    fetchMock.mockResolvedValueOnce(json({ detail: "Authentification requise." }, 401));
    const error = await failure(fetchUnivariateNumeric([1], "k"));
    expect(error.message).toMatch(/session a expiré.*vos données y sont toujours/);
    expect(error.retryable).toBe(true);
  });

  it("supporte une page d'erreur qui n'est pas du JSON (504 de l'hébergeur)", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>Gateway Timeout</html>", { status: 504 }));
    const error = await failure(fetchUnivariateNumeric([1], "k"));
    expect(error.message).toBe("Le moteur statistique ne répond pas. Réessayez dans quelques instants.");
  });
});

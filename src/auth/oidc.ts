import { GoogleAuth, type IdTokenClient } from "google-auth-library";

export interface AuthHeaderProvider {
  getAuthorizationHeader(audience: string): Promise<string | undefined>;
}

export class NoopAuthHeaderProvider implements AuthHeaderProvider {
  async getAuthorizationHeader(): Promise<string | undefined> {
    return undefined;
  }
}

export class GoogleOidcAuthHeaderProvider implements AuthHeaderProvider {
  private readonly auth: GoogleAuth;
  private readonly clients = new Map<string, Promise<IdTokenClient>>();

  constructor(auth: GoogleAuth = new GoogleAuth()) {
    this.auth = auth;
  }

  private getClient(audience: string): Promise<IdTokenClient> {
    let clientPromise = this.clients.get(audience);
    if (!clientPromise) {
      clientPromise = this.auth.getIdTokenClient(audience).catch((err) => {
        // Evict failed promise so subsequent requests can retry.
        this.clients.delete(audience);
        throw err;
      });
      this.clients.set(audience, clientPromise);
    }
    return clientPromise;
  }

  async getAuthorizationHeader(audience: string): Promise<string | undefined> {
    const client = await this.getClient(audience);
    const headers = await client.getRequestHeaders(audience);
    const authorization = headers.get("authorization");
    if (!authorization) {
      throw new Error(`OIDC client did not return an Authorization header for ${audience}`);
    }
    return authorization;
  }
}

export function createAuthHeaderProvider(mode: "oidc" | "none"): AuthHeaderProvider {
  if (mode === "none") {
    return new NoopAuthHeaderProvider();
  }
  return new GoogleOidcAuthHeaderProvider();
}

import { vi } from "vitest";

export const USER_ID = "00000000-0000-0000-0000-000000000004";

type Options = {
  claims?: Record<string, unknown> | null;
  claimsError?: unknown;
  user?: { id: string } | null;
  userError?: unknown;
  row?: unknown;
  rowError?: unknown;
  signIn?: { error: unknown };
  rpc?: { error: unknown };
  update?: { error: unknown };
  verify?: { error: unknown };
};

export const goodRow = {
  id: USER_ID, full_name: "Perfil ficticio", email: "u4@example.invalid", phone: null, role: "buyer", is_active: true,
};

// Cliente de Supabase simulado. Ninguna prueba sale a la red.
export function fakeClient(options: Options = {}) {
  const select = vi.fn();
  const eq = vi.fn();
  const from = vi.fn(() => ({
    select: select.mockReturnValue({
      eq: eq.mockReturnValue({
        maybeSingle: async () => ({ data: options.row === undefined ? goodRow : options.row, error: options.rowError ?? null }),
      }),
    }),
  }));
  const client = {
    auth: {
      getClaims: vi.fn(async () => ({
        data: options.claims === null ? null : { claims: options.claims ?? { sub: USER_ID } },
        error: options.claimsError ?? null,
      })),
      getUser: vi.fn(async () => ({
        data: { user: options.user === undefined ? { id: USER_ID } : options.user },
        error: options.userError ?? null,
      })),
      signInWithPassword: vi.fn(async () => options.signIn ?? { error: null }),
      signOut: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(async () => options.update ?? { error: null }),
      verifyOtp: vi.fn(async () => options.verify ?? { error: null }),
    },
    from,
    rpc: vi.fn(async () => options.rpc ?? { error: null }),
  };
  return { client, select, eq, from };
}

export const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.set(key, value);
  return data;
};

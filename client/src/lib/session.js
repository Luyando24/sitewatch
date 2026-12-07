import { supabase } from "./supabase";

const TOKEN_KEY = "sw360_token";

// Hand out a token the API will accept: the live Supabase session is preferred
// because getSession() refreshes it when it has expired. The stored copy is
// only a fallback for builds without Supabase config.
export async function getAccessToken() {
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) {
        localStorage.setItem(TOKEN_KEY, token);
        return token;
      }
    } catch {
      // Fall through to the stored token.
    }
  }
  return localStorage.getItem(TOKEN_KEY);
}

// Forces a refresh after the API rejected the token. `expired` is set only
// when Supabase says the refresh token itself is no longer valid, so a
// transient network failure does not sign the user out.
export async function refreshAccessToken() {
  if (!supabase) return { token: null };
  try {
    const { data, error } = await supabase.auth.refreshSession();
    const token = data?.session?.access_token;
    if (!error && token) {
      localStorage.setItem(TOKEN_KEY, token);
      return { token };
    }
    const expired = error?.status >= 400 && error?.status < 500;
    return { token: null, expired };
  } catch {
    return { token: null };
  }
}

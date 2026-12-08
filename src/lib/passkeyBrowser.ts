/**
 * The browser's half of a passkey: asks the phone or computer for Face ID,
 * Touch ID, a fingerprint or Windows Hello. Browser only.
 *
 * The server sends the challenge as JSON (base64url text where the browser
 * wants raw bytes), and wants the answer back as JSON. Newer browsers
 * convert both ways themselves; older ones get the small conversions below.
 * Everything else (checking the answer, setting the session) happens on the
 * server: see lib/passkeyServer.
 */

import { useSyncExternalStore } from "react";

type Json = Record<string, unknown>;

/** Whether this browser can use passkeys at all. */
export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
}

const never = () => () => {};

/** passkeysSupported() for a component: false while rendering on the server, then the browser's answer. */
export function usePasskeysSupported(): boolean {
  return useSyncExternalStore(never, passkeysSupported, () => false);
}

function fromBase64url(text: string): ArrayBuffer {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return bytes.buffer;
}

function toBase64url(buffer: ArrayBuffer | null | undefined): string | undefined {
  if (!buffer) return undefined;
  let text = "";
  for (const byte of new Uint8Array(buffer)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type WithJson = typeof PublicKeyCredential & {
  parseRequestOptionsFromJSON?: (o: Json) => PublicKeyCredentialRequestOptions;
  parseCreationOptionsFromJSON?: (o: Json) => PublicKeyCredentialCreationOptions;
};

function credentialList(list: unknown): PublicKeyCredentialDescriptor[] | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.map((c: Json) => ({ ...(c as object), type: "public-key", id: fromBase64url(String(c.id)) }) as PublicKeyCredentialDescriptor);
}

function requestOptions(json: Json): PublicKeyCredentialRequestOptions {
  const native = (PublicKeyCredential as WithJson).parseRequestOptionsFromJSON;
  if (native) return native(json);
  return { ...(json as object), challenge: fromBase64url(String(json.challenge)), allowCredentials: credentialList(json.allowCredentials) } as PublicKeyCredentialRequestOptions;
}

function creationOptions(json: Json): PublicKeyCredentialCreationOptions {
  const native = (PublicKeyCredential as WithJson).parseCreationOptionsFromJSON;
  if (native) return native(json);
  const user = json.user as Json;
  return {
    ...(json as object),
    challenge: fromBase64url(String(json.challenge)),
    user: { ...(user as object), id: fromBase64url(String(user.id)) },
    excludeCredentials: credentialList(json.excludeCredentials),
  } as PublicKeyCredentialCreationOptions;
}

function answerJson(credential: PublicKeyCredential): Json {
  const withJson = credential as PublicKeyCredential & { toJSON?: () => Json };
  if (typeof withJson.toJSON === "function") return withJson.toJSON();
  const r = credential.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const response: Json = { clientDataJSON: toBase64url(r.clientDataJSON) };
  if ("attestationObject" in r && r.attestationObject) {
    response.attestationObject = toBase64url(r.attestationObject);
    response.transports = typeof r.getTransports === "function" ? r.getTransports() : [];
  } else {
    response.authenticatorData = toBase64url(r.authenticatorData);
    response.signature = toBase64url(r.signature);
    response.userHandle = toBase64url(r.userHandle);
  }
  return {
    id: credential.id,
    rawId: credential.id,
    type: "public-key",
    response,
    clientExtensionResults: credential.getClientExtensionResults(),
    authenticatorAttachment: credential.authenticatorAttachment ?? undefined,
  };
}

/** Signs a sign-in challenge with one of this device's passkeys. Null when the person closed the prompt. */
export async function signChallenge(options: Json): Promise<Json | null> {
  const credential = (await navigator.credentials.get({ publicKey: requestOptions(options) }).catch(cancelled)) as PublicKeyCredential | null;
  return credential ? answerJson(credential) : null;
}

/** Makes a new passkey on this device. Null when the person closed the prompt. */
export async function makePasskey(options: Json): Promise<Json | null> {
  const credential = (await navigator.credentials.create({ publicKey: creationOptions(options) }).catch(cancelled)) as PublicKeyCredential | null;
  return credential ? answerJson(credential) : null;
}

/**
 * The browser says NotAllowedError both when the person closes the prompt
 * and when it times out: neither is worth an error message. Anything else is.
 */
function cancelled(error: unknown): null {
  if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError")) return null;
  if (error instanceof DOMException && error.name === "InvalidStateError") {
    throw new Error("This device already has a passkey for your account.");
  }
  throw new Error("This device couldn't use a passkey. Sign in with your email instead.");
}

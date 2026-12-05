import { randomBytes } from "node:crypto";
import type { Auth } from "firebase-admin/auth";
import { estEmailAdmin } from "./admin-emails";

type AuthProvision = Pick<Auth, "createUser" | "setCustomUserClaims" | "updateUser">;

export function adresseAssistantNormalisee(adresse: string): string | null {
  const email = adresse.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !estEmailAdmin(email) ? email : null;
}

/**
 * Crée une identité inactive, la marque comme dédiée, puis autorise la connexion.
 * Firebase refuse une adresse en double. Aucun droit ni secret n'est délivré.
 */
export async function provisionnerNouvelleIdentiteAssistant(
  auth: AuthProvision,
  adresse: string,
  tracer?: (uid: string) => Promise<unknown>,
) {
  const email = adresseAssistantNormalisee(adresse);
  if (!email) throw new Error("Une adresse dédiée valide est nécessaire.");
  const user = await auth.createUser({
    email, password: randomBytes(48).toString("base64url"), emailVerified: false, disabled: true,
  });
  await auth.setCustomUserClaims(user.uid, { assistantDedie: true });
  await tracer?.(user.uid);
  await auth.updateUser(user.uid, { disabled: false });
  return { uid: user.uid };
}

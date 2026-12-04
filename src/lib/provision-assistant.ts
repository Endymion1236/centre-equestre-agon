import { randomBytes } from "node:crypto";
import type { Auth } from "firebase-admin/auth";
import { estEmailAdmin } from "./admin-emails";

type AuthProvision = Pick<Auth, "createUser" | "setCustomUserClaims" | "updateUser">;

/**
 * À utiliser dans un parcours de provisionnement de confiance côté serveur.
 * Commence toujours par une nouvelle identité inactive; Firebase refuse une
 * adresse en double. Aucun droit applicatif, lien ou secret n'est délivré.
 */
export async function provisionnerNouvelleIdentiteAssistant(auth: AuthProvision, adresse: string) {
  const email = adresse.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || estEmailAdmin(email)) {
    throw new Error("Une adresse dédiée valide est nécessaire.");
  }
  const user = await auth.createUser({
    email, password: randomBytes(48).toString("base64url"), emailVerified: false, disabled: true,
  });
  await auth.setCustomUserClaims(user.uid, { assistantDedie: true });
  await auth.updateUser(user.uid, { disabled: false });
  return { uid: user.uid };
}

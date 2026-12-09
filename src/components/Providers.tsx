"use client";

import { AuthProvider } from "@/lib/auth-context";
import { VitrineProvider } from "@/hooks/useVitrineImages";
import { ThemeSaisonProvider } from "@/hooks/useThemeSaison";
import { ReactNode } from "react";
import { MotionConfig } from "motion/react";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <VitrineProvider>
        <ThemeSaisonProvider>
          {/* « Réduire les animations » du téléphone respecté partout (components/public/Animations). */}
          <MotionConfig reducedMotion="user">{children}</MotionConfig>
        </ThemeSaisonProvider>
      </VitrineProvider>
    </AuthProvider>
  );
}

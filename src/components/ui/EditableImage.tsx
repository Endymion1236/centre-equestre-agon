"use client";

import { useState, useRef, useCallback } from "react";
import { useAuth } from "@/lib/auth-context";
import { useVitrineImages, VitrineImageKey } from "@/hooks/useVitrineImages";
import { Loader2, CheckCircle, Camera } from "lucide-react";

interface EditableImageProps {
  /** Clé unique de l'image (ex: "hero-plage", "equipe-nicolas") */
  imageKey: VitrineImageKey;
  /** Classes CSS appliquées au conteneur */
  className?: string;
  /** Style inline du conteneur */
  style?: React.CSSProperties;
  /** Rendu du contenu par-dessus l'image */
  children?: React.ReactNode;
  /** Label affiché dans le bouton d'upload */
  label?: string;
  /** Mode d'affichage : "background" (div avec bg) ou "img" (balise img) */
  mode?: "background" | "img";
  /** Alt text pour le mode img */
  alt?: string;
}

export function EditableImage({
  imageKey,
  className = "",
  style = {},
  children,
  label,
  mode = "background",
  alt = "",
}: EditableImageProps) {
  const { user, isAdmin } = useAuth();
  const { getImage, refresh } = useVitrineImages();
  const [uploading, setUploading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [hover, setHover] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const currentUrl = getImage(imageKey);

  const handleUpload = useCallback(async (file: File) => {
    if (!user?.email) return;
    setUploading(true);
    setError("");
    setSuccess(false);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("key", imageKey);
      // Envoyer le token Firebase au lieu de l'email (vérification serveur)
      const token = await user.getIdToken();
      formData.append("authToken", token);

      const res = await fetch("/api/upload-vitrine", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Erreur upload");

      setSuccess(true);
      refresh();
      setTimeout(() => setSuccess(false), 3000);
    } catch (err: any) {
      setError(err.message);
      setTimeout(() => setError(""), 4000);
    } finally {
      setUploading(false);
    }
  }, [user, imageKey, refresh]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    // Reset pour permettre re-upload du même fichier
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && file.type.startsWith("image/")) handleUpload(file);
  };

  // Rendu commun : overlay admin
  const adminOverlay = isAdmin ? (
    <>
      {/* Input file caché */}
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        style={{ display: "none" }}
      />

      {/* Petit bouton dans le coin, réservé aux administrateurs (le site
          vitrine ne le montre jamais aux familles). Avant, une zone couvrait
          toute la photo et prenait les clics des boutons posés dessus
          (« Réserver », 26/12/2026). */}
      <button
        type="button"
        title={`${label || "Changer la photo"} — JPG / PNG / WEBP, 8 Mo au plus (vous seul voyez ce bouton, en tant qu'administrateur)`}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (!uploading) inputRef.current?.click(); }}
        onDragOver={(e) => { e.preventDefault(); setHover(true); }}
        onDragLeave={() => setHover(false)}
        onDrop={(e) => { setHover(false); handleDrop(e); }}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          // En bas : en haut, la barre du site (fixe) le cachait sur la photo d'accueil.
          position: "absolute", bottom: "0.6rem", right: "0.6rem", zIndex: 100,
          display: "flex", alignItems: "center", gap: "0.35rem",
          border: "none", borderRadius: "8px", padding: "0.3rem 0.6rem", cursor: "pointer",
          fontFamily: "sans-serif", fontSize: "0.7rem", fontWeight: 700, color: "white",
          background: error ? "rgba(220,38,38,0.9)" : success ? "rgba(22,163,74,0.9)" : hover ? "rgba(12,26,46,0.9)" : "rgba(12,26,46,0.6)",
          backdropFilter: "blur(4px)", transition: "background 0.2s",
        }}
      >
        {uploading ? <Loader2 size={13} style={{ animation: "spin 1s linear infinite" }} />
          : success ? <CheckCircle size={13} /> : <Camera size={13} />}
        {uploading ? "Envoi…" : success ? "Photo mise à jour" : error ? error.slice(0, 40) : "Photo"}
      </button>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </>
  ) : null;

  // ── Mode background ──
  if (mode === "background") {
    const bgImage = currentUrl
      ? `url('${currentUrl}')`
      : (style.backgroundImage || undefined);

    return (
      <div
        className={`${className} ${!currentUrl ? "bg-hero" : ""}`}
        style={{
          ...style,
          position: "relative",
          ...(bgImage ? { backgroundImage: bgImage } : {}),
          backgroundSize: "cover",
          backgroundPosition: style.backgroundPosition || "center 40%",
        }}
      >
        {/* Contenu d'abord */}
        {children}
        {/* Overlay admin par-dessus tout */}
        {adminOverlay}
      </div>
    );
  }

  // ── Mode img ──
  return (
    <div className={className} style={{ ...style, position: "relative" }}>
      {currentUrl ? (
        <img
          src={currentUrl}
          alt={alt}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        <div style={{
          width: "100%", height: "100%", minHeight: "200px",
          background: "linear-gradient(135deg, #e0e7ff, #c7d2fe)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <Camera size={40} style={{ color: "#6366f1", opacity: 0.4 }} />
        </div>
      )}
      {adminOverlay}
      {children}
    </div>
  );
}

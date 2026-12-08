import axios from "axios";
import i18n from "../i18n";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "", // chaîne vide = requêtes relatives
  headers: { "Content-Type": "application/json" },
  // Sans timeout explicite, axios attend indéfiniment (défaut: 0) — une
  // requête bloquée sur un réseau mobile/instable resterait "en cours" sans
  // jamais afficher d'erreur à l'utilisateur.
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/**
 * Le serveur répond en français : ses messages (`message`, et ceux des
 * champs dans `errors`) sont traduits ici dans la langue de l'interface,
 * pour tous les écrans à la fois. Un message sans traduction reste tel quel.
 */
function translateServerMessages(data: unknown): void {
  if (!data || typeof data !== "object") return;
  const body = data as { message?: unknown; errors?: unknown };
  if (typeof body.message === "string" && body.message) {
    body.message = i18n.t(body.message);
  }
  if (Array.isArray(body.errors)) {
    for (const item of body.errors) {
      if (item && typeof item === "object" && typeof (item as { message?: unknown }).message === "string") {
        (item as { message: string }).message = i18n.t((item as { message: string }).message);
      }
    }
  }
}

api.interceptors.response.use(
  (res) => {
    translateServerMessages(res.data);
    return res;
  },
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem("token");
    }
    translateServerMessages(error.response?.data);
    return Promise.reject(error);
  },
);

export default api;

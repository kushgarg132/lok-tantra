// Contract of the backend auth routes (/api/auth/*), used by the frontend sign-in UI.
export type UserRole = "USER" | "RESEARCHER" | "MODERATOR" | "ADMIN";

export interface AuthUser {
  id:    string;
  email: string;
  name:  string | null;
  image: string | null;
  role:  UserRole;
}

/** GET /api/auth/me; POST login, google and a 201 register also return it. */
export interface AuthUserResponse {
  user: AuthUser | null;
}

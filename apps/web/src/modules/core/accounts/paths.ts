/** Account pages on both sites (Task 3.4, decision Q5): the same paths on each site. */
export const ACCOUNT_PATHS = {
  account: "/compte",
  signUp: "/compte/inscription",
  verification: "/compte/verification",
  login: "/compte/connexion",
  forgotPassword: "/compte/mot-de-passe-oublie",
  resetPassword: "/compte/nouveau-mot-de-passe",
} as const;

/** Query parameter of the login page after a password reset: it then says the password was changed. */
export const PASSWORD_CHANGED_PARAM = "mot-de-passe-modifie";

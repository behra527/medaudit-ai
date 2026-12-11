import { api } from "./api";
import type { User } from "../types";
export interface Account extends User {
  active: boolean;
  createdAt: string;
}
export type Session = Account;
interface Input {
  name: string;
  email: string;
  department: string;
  password: string;
}
export const login = (email: string, password: string) =>
  api<Session>("/auth/login", "POST", { email, password });
export const readAccounts = () => api<Account[]>("/users");
export const createAccount = (input: Input, setup = false) =>
  api<{ account: Account; recoveryCode: string }>(
    setup ? "/auth/setup" : "/users",
    "POST",
    input,
  );
export const updateAccount = (
  id: string,
  patch: Partial<Pick<Account, "name" | "department" | "active">>,
) => api<Account>("/users/" + id, "PATCH", patch);
export const adminResetPassword = async (id: string, password: string) =>
  (
    await api<{ recoveryCode: string }>("/users/" + id + "/reset", "POST", {
      password,
    })
  ).recoveryCode;
export const resetPassword = async (
  email: string,
  code: string,
  password: string,
) =>
  (
    await api<{ recoveryCode: string }>("/auth/reset", "POST", {
      email,
      code,
      password,
    })
  ).recoveryCode;

import { DEFAULT_SETTINGS, type Role } from "@hungerbytes/core";

/** Demo data (README section 9). Every demo account's password is "demo1234". */
export const DEMO_PASSWORD = "demo1234";

export const DEMO_USERS: {
  id: string;
  username: string;
  displayName: string;
  studentId: string | null;
  role: Role;
  /** Meal Plan balance in pesewas; students only. */
  balance?: number;
}[] = [
  {
    id: "u_ama",
    username: "ama",
    displayName: "Ama Mensah",
    studentId: "51232026",
    role: "student",
    balance: 3000,
  },
  {
    id: "u_kofi",
    username: "kofi",
    displayName: "Kofi Boateng",
    studentId: "51242026",
    role: "student",
    balance: 1500,
  },
  {
    id: "u_esi",
    username: "esi",
    displayName: "Esi Owusu",
    studentId: "51252026",
    role: "student",
    balance: 11000,
  },
  { id: "u_ben", username: "ben", displayName: "Ben", studentId: null, role: "counter" },
  { id: "u_akos", username: "akos", displayName: "Akos", studentId: null, role: "kitchen" },
  { id: "u_admin", username: "admin", displayName: "Admin", studentId: null, role: "admin" },
];

export const DEMO_MENU = [
  { id: "jollof", name: "Jollof rice", pricePesewas: 1500 },
  { id: "chicken", name: "Fried chicken", pricePesewas: 1500 },
  { id: "fish", name: "Fried fish", pricePesewas: 2000 },
  { id: "egg", name: "Boiled egg", pricePesewas: 500 },
  { id: "waakye", name: "Waakye", pricePesewas: 1800 },
  { id: "banku", name: "Banku", pricePesewas: 5000 },
].map((m, i) => ({ ...m, sort: i, startingPortions: 30 }));

export const DEMO_SETTINGS = DEFAULT_SETTINGS;

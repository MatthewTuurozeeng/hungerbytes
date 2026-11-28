import { DEFAULT_SETTINGS, type MenuCategory, type Role } from "@hungerbytes/core";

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

/**
 * Today's Hallmark menu. Prices in pesewas. Drinks start with more stock.
 * `sort` keeps each section in this order: Food, Sides & extras, Drinks, then Takeout.
 */
const FOOD: [id: string, name: string, price: number, description: string][] = [
  ["jollof", "Jollof rice", 1500, "Smoky party-style jollof"],
  ["plain_rice", "Plain rice", 1000, "Steamed white rice"],
  ["fried_rice", "Fried rice", 1500, "With mixed vegetables"],
  ["fufu", "Fufu", 2000, "With light soup"],
  ["banku", "Banku", 5000, "With grilled tilapia and pepper"],
  ["kenkey", "Kenkey platter", 2500, "With fried fish, pepper and shito"],
  ["redred", "Red red", 1800, "Bean stew, fried plantain and gari"],
  ["indomie", "Indomie noodles", 1500, "Stir-fried with egg and vegetables"],
  ["spaghetti", "Stir-fry spaghetti", 1800, "With vegetables and sausage"],
];
const SIDES: typeof FOOD = [
  ["chicken", "Chicken thigh", 1500, "Grilled, well seasoned"],
  ["sausage", "Sausages", 800, "Two grilled sausages"],
  ["egg", "Boiled egg", 500, "Hard boiled"],
  ["fried_egg", "Fried egg", 500, "Sunny side up"],
];
const DRINKS: typeof FOOD = [
  ["water_small", "Water 0.5 L", 200, "Still water, small bottle"],
  ["water_large", "Water 1.5 L", 500, "Still water, large bottle"],
  ["malta", "Malta Guinness", 1000, "Chilled malt drink"],
  ["cocktail", "Fruit cocktail", 800, "Chilled fruit drink"],
  ["coke", "Coca-Cola", 800, "Chilled, 350 ml"],
];

/** Takeout: for students taking their food away. */
const TAKEOUT: typeof FOOD = [
  ["paper_bag", "Paper bag", 200, "To carry your food away"],
  ["plate", "Takeaway container", 200, "Disposable, with a lid"],
];

const section = (
  items: typeof FOOD,
  category: MenuCategory,
  firstSort: number,
  startingPortions: number,
) =>
  items.map(([id, name, pricePesewas, description], i) => ({
    id,
    name,
    pricePesewas,
    description,
    category,
    sort: firstSort + i,
    startingPortions,
  }));

export const DEMO_MENU = [
  ...section(FOOD, "main", 0, 30),
  ...section(SIDES, "side", 20, 30),
  ...section(DRINKS, "drink", 40, 48),
  ...section(TAKEOUT, "takeout", 60, 200),
];

export const DEMO_SETTINGS = DEFAULT_SETTINGS;

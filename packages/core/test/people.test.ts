import { describe, expect, it } from "vitest";
import { parseRoster } from "../src";

const HEAD = "username,name,student_id,role\n";

describe("parseRoster", () => {
  it("reads students and staff, as Excel saves them", () => {
    const { people, problems } = parseRoster(
      `\uFEFF${HEAD.replace("\n", "\r\n")}Kwame.A,"Asante, Kwame",90012027,Student\r\nefua,Efua O'Darko,,counter\r\n\r\n`,
    );
    expect(problems).toEqual([]);
    expect(people).toEqual([
      {
        username: "kwame.a",
        name: "Asante, Kwame",
        studentId: "90012027",
        role: "student",
      },
      {
        username: "efua",
        name: "Efua O'Darko",
        studentId: null,
        role: "counter",
      },
    ]);
  });

  it("lists every problem with its line", () => {
    const { problems } = parseRoster(
      `${HEAD}a1,Ann Lee,123,student\nb1,Bo Li,,student\nc1,Cy Lo,90012027,kitchen\nd1,D,90022027,student\ne1,Ed No,,chef\n90012027,Fi Po,90032027,student`,
    );
    expect(problems.map((p) => p.slice(0, 7))).toEqual([
      "Line 2:",
      "Line 3:",
      "Line 4:",
      "Line 5:",
      "Line 6:",
      "Line 7:",
    ]);
  });

  it("refuses the same username or student ID twice, a missing column and an empty file", () => {
    const { problems } = parseRoster(
      `${HEAD}a1,Ann Lee,90012027,student\nA1,Al Li,90022027,student\nb1,Bo Li,90012027,student`,
    );
    expect(problems).toEqual([
      "Line 3: a1 is already on line 2.",
      "Line 4: 90012027 is already on line 2.",
    ]);
    expect(parseRoster("username,name\n").problems[0]).toContain("student_id, role");
    expect(parseRoster(HEAD).problems).toEqual(["The file has no people in it."]);
  });
});

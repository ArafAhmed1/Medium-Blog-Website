import { describe, expect, it } from "vitest";
import {
  changePasswordInput,
  commentInput,
  createPostInput,
  emailSchema,
  signinInput,
  signupInput,
  tagSchema,
  updatePostInput,
  updateProfileInput,
  usernameSchema,
} from "./index";

describe("shared input schemas", () => {
  it("normalizes usernames and emails", () => {
    expect(usernameSchema.parse("  Maya_Chen ")).toBe("maya_chen");
    expect(emailSchema.parse("  Maya@Inkwell.DEV ")).toBe("maya@inkwell.dev");
    expect(usernameSchema.safeParse("ab").success).toBe(false);
    expect(usernameSchema.safeParse("has spaces").success).toBe(false);
  });

  it("validates signup and signin payloads", () => {
    const signup = signupInput.safeParse({
      name: "Maya Chen",
      username: "maya_chen",
      email: "maya@inkwell.dev",
      password: "password123",
    });
    expect(signup.success).toBe(true);

    expect(
      signupInput.safeParse({
        name: "A",
        username: "!",
        email: "nope",
        password: "short",
      }).success,
    ).toBe(false);

    expect(signinInput.safeParse({ email: "maya@inkwell.dev", password: "x" }).success).toBe(true);
    expect(signinInput.safeParse({ email: "maya@inkwell.dev", password: "" }).success).toBe(false);
  });

  it("enforces password rules on change-password input", () => {
    expect(
      changePasswordInput.safeParse({
        currentPassword: "password123",
        newPassword: "new-password-456",
      }).success,
    ).toBe(true);

    const reused = changePasswordInput.safeParse({
      currentPassword: "password123",
      newPassword: "password123",
    });
    expect(reused.success).toBe(false);
    if (!reused.success) {
      expect(reused.error.issues[0]?.path).toEqual(["newPassword"]);
    }

    expect(
      changePasswordInput.safeParse({ currentPassword: "", newPassword: "short" }).success,
    ).toBe(false);
  });

  it("applies post defaults and rejects unsafe cover URLs", () => {
    const parsed = createPostInput.parse({ title: "Hello" });
    expect(parsed).toMatchObject({
      title: "Hello",
      content: "",
      excerpt: "",
      tags: [],
      published: false,
    });

    const unsafe = createPostInput.safeParse({
      title: "Hello",
      coverImage: "javascript:alert(1)",
    });
    expect(unsafe.success).toBe(false);

    const local = createPostInput.safeParse({
      title: "Hello",
      coverImage: "http://localhost:8787/uploads/abc.png",
    });
    expect(local.success).toBe(true);
  });

  it("validates partial updates and tags", () => {
    expect(updatePostInput.safeParse({}).success).toBe(false);
    expect(updatePostInput.safeParse({ title: "Fresh title" }).success).toBe(true);
    expect(updateProfileInput.safeParse({}).success).toBe(false);
    expect(updateProfileInput.safeParse({ bio: "" }).success).toBe(true);
    expect(tagSchema.safeParse("Design Systems").success).toBe(true);
    expect(tagSchema.safeParse("x").success).toBe(false);
    expect(commentInput.safeParse({ content: "  " }).success).toBe(false);
    expect(commentInput.safeParse({ content: "Nice piece." }).success).toBe(true);
  });
});

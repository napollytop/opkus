import { createAuth } from "./better_auth_test";

async function run() {
  const auth = await createAuth();
  // signup testing
  const testEmail = `test-${Date.now()}@example.com`;
  const testPassword = "owner123";

  const signUpRes = await auth.api.signUpEmail({
    body: {
      email: testEmail,
      password: testPassword,
      name: "test user",
    },
  });
  console.log("SignUp: ", signUpRes);

  // signin testing
  const signInRes = await auth.api.signInEmail({
    body: {
      email: testEmail,
      password: testPassword,
    },
  });

  console.log("signin: ", signInRes);
}

run().catch(console.error);

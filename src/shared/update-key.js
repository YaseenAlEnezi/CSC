// The public half of the key that signs releases. `npm run release` fills it in on the first
// release; the private half stays in ~/.csc-release-key.pem on the computer that releases.
// While it is empty, the app tells people about new versions but does not install them.
export const UPDATE_PUBLIC_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAgL0gtYK1Juxy2BE1gd5d9pJu7QeYa5ZYoY7imHK6r7s=\n-----END PUBLIC KEY-----\n"

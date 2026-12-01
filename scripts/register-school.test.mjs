import { describe, expect, it } from "vitest";
import { buildSchoolDocument, validateRegistration } from "./register-school.mjs";
import assetReferenceCases from "../shared/asset-reference-cases.json";

const validRegistration = {
  id: "sanroque-es",
  name: "San Roque Elementary School",
  nickname: "San Roque ES",
  tagline: "Everyone is an Achiever",
  colorGradientTag: "#50A61E",
  logoUrl: "/assets/school-logo.png",
  videoUrl: "",
  schoolInfo: {
    region: "IX",
    divisionOffice: "Schools Division Office of Davao de Oro",
    district: "New Bataan",
  },
  schoolHead: { name: "", position: "", email: "", phoneNumber: "" },
  firebaseConfig: {
    apiKey: "public-api-key",
    authDomain: "san-roquees.firebaseapp.com",
    projectId: "san-roquees",
    storageBucket: "san-roquees.firebasestorage.app",
    messagingSenderId: "123456789",
    appId: "1:123456789:web:example",
  },
  auditLogApiUrl: "",
  feedbackApiUrl: "",
};

describe("school registration schema", () => {
  it('normalizes supported school type aliases and rejects unknown types before writing', () => {
    for (const [schoolType, expected] of [['ES', 'ES'], ['JHS', 'JHS'], ['JHS+SHS', 'JHS_SHS'], ['SHS', 'SHS']]) {
      const registration = validateRegistration({ ...validRegistration, schoolType });
      expect(registration.schoolType).toBe(expected);
      expect(buildSchoolDocument(registration, {}, 'server-time').schoolType).toBe(expected);
    }
    for (const schoolType of ['unknown', 'IS', 'ES_JHS', 'ES+JHS+SHS', 7, {}, true]) {
      expect(() => validateRegistration({ ...validRegistration, schoolType })).toThrow('schoolType must be one of');
    }
  });

  it('retains an existing school type when omitted from an older registration JSON', () => {
    const registration = validateRegistration(validRegistration);
    expect(registration).not.toHaveProperty('schoolType');
    expect(buildSchoolDocument(registration, { schoolType: 'JHS' }, 'server-time').schoolType).toBe('JHS');
  });

  it.each(assetReferenceCases.accepted)("normalizes video paths and hosted URLs: $input", ({ input, expected }) => {
    expect(validateRegistration({ ...validRegistration, videoUrl: input }).videoUrl).toBe(expected);
  });
  it.each(assetReferenceCases.rejected.filter(value => value.trim()))("rejects invalid video references: %s", videoUrl => {
    expect(() => validateRegistration({ ...validRegistration, videoUrl })).toThrow("videoUrl must be empty");
  });
  it('allows an empty optional video', () => {
    for (const videoUrl of ['', '   ']) expect(validateRegistration({ ...validRegistration, videoUrl }).videoUrl).toBe('');
    for (const videoUrl of [null, undefined, 7, {}]) {
      expect(() => validateRegistration({ ...validRegistration, videoUrl })).toThrow('videoUrl must be empty');
    }
  });
  it.each(assetReferenceCases.accepted)("normalizes a logo path or hosted URL: $input", ({ input, expected }) => {
    const registration = validateRegistration({ ...validRegistration, logoUrl: input });
    expect(registration.logoUrl).toBe(expected);
    expect(buildSchoolDocument(registration, {}, "server-time").logoUrl).toBe(expected);
  });

  it.each(assetReferenceCases.rejected)("rejects an invalid logo reference: %s", (logoUrl) => {
    expect(() => validateRegistration({ ...validRegistration, logoUrl })).toThrow("logoUrl must be a website image path");
  });

  it.each([null, undefined, 7, {}, []])("rejects a non-string logo reference: %s", (logoUrl) => {
    expect(() => validateRegistration({ ...validRegistration, logoUrl })).toThrow("logoUrl must be a website image path");
  });

  it("validates and trims an optional projectName for the central registry", () => {
    expect(validateRegistration(validRegistration)).not.toHaveProperty("projectName");
    expect(validateRegistration({ ...validRegistration, projectName: " Project Achieve " }).projectName).toBe("Project Achieve");
    for (const projectName of [7, null, "a".repeat(121)]) {
      expect(() => validateRegistration({ ...validRegistration, projectName })).toThrow("projectName must be a string");
    }
  });
  it("preserves colorGradientTag in the document written to the central registry", () => {
    expect(validateRegistration({ ...validRegistration, colorGradientTag: "#50a61e" }).colorGradientTag)
      .toBe("#50a61e");
  });

  it("keeps colorGradientTag optional and preserves its supplied value", () => {
    const { colorGradientTag, ...withoutColorGradientTag } = validRegistration;
    expect(validateRegistration(withoutColorGradientTag)).not.toHaveProperty("colorGradientTag");
    expect(validateRegistration({ ...validRegistration, colorGradientTag: "#50a61e" }).colorGradientTag)
      .toBe("#50a61e");
  });

  it("keeps canUseEduAI optional, preserves booleans, and rejects non-boolean values", () => {
    expect(validateRegistration({ ...validRegistration, canUseEduAI: true }).canUseEduAI).toBe(true);
    expect(validateRegistration({ ...validRegistration, canUseEduAI: false }).canUseEduAI).toBe(false);
    expect(() => validateRegistration({ ...validRegistration, canUseEduAI: "true" }))
      .toThrow("canUseEduAI must be a boolean");
  });

  it.each(["", "green", "#50A61", "#50A61E00"])(
    "rejects an invalid colorGradientTag: %s",
    (colorGradientTag) => {
      expect(() => validateRegistration({ ...validRegistration, colorGradientTag }))
        .toThrow("colorGradientTag must be a six-digit hexadecimal color");
    },
  );

  it("preserves additional top-level and nested fields from the uploaded JSON", () => {
    const registration = validateRegistration({
      ...validRegistration,
      brand: { accent: "#123456" },
      schoolInfo: { ...validRegistration.schoolInfo, municipality: "New Bataan" },
      schoolHead: { ...validRegistration.schoolHead, officeHours: { start: "08:00" } },
      firebaseConfig: { ...validRegistration.firebaseConfig, measurementId: "G-EXAMPLE" },
    });

    expect(registration.brand).toEqual({ accent: "#123456" });
    expect(registration.schoolInfo.municipality).toBe("New Bataan");
    expect(registration.schoolHead.officeHours).toEqual({ start: "08:00" });
    expect(registration.firebaseConfig.measurementId).toBe("G-EXAMPLE");
  });

  it("updates the same document in place and retains fields omitted from the new JSON", () => {
    const serverTimestamp = { generated: true };
    const registration = validateRegistration({
      ...validRegistration,
      schoolHead: { ...validRegistration.schoolHead, name: "Updated Principal" },
      firebaseConfig: {
        ...validRegistration.firebaseConfig,
        measurementId: "G-UPDATED",
      },
    });
    const existingDocument = {
      legacySchemaField: { retained: true },
      schoolHead: {
        name: "Previous Principal",
        customField: "keep",
        updatedAt: "old timestamp",
      },
      firebaseConfig: { measurementId: "G-OLD", existingExtension: "keep" },
    };
    const document = buildSchoolDocument(registration, existingDocument, serverTimestamp);

    expect(document.legacySchemaField).toEqual({ retained: true });
    expect(document.schoolHead.name).toBe("Updated Principal");
    expect(document.schoolHead.customField).toBe("keep");
    expect(document.schoolHead.updatedAt).toBe(serverTimestamp);
    expect(document.firebaseConfig.measurementId).toBe("G-UPDATED");
    expect(document.firebaseConfig.existingExtension).toBe("keep");
    expect(document.updatedAt).toBe(serverTimestamp);
    expect(document.enabled).toBe(true);
  });

  it("preserves all optional fields when they are omitted from the update JSON", () => {
    const registrationWithoutOptionalFields = Object.fromEntries(
      Object.entries(validRegistration).filter(([field]) =>
        !["schoolInfo", "schoolHead", "auditLogApiUrl", "feedbackApiUrl"].includes(field),
      ),
    );
    const registration = validateRegistration(registrationWithoutOptionalFields);
    const existingDocument = {
      schoolInfo: { region: "IX" },
      schoolHead: { name: "Current Principal" },
      auditLogApiUrl: "https://example.test/audit",
      feedbackApiUrl: "https://example.test/feedback",
    };
    const document = buildSchoolDocument(registration, existingDocument, "server-time");

    expect(document.schoolInfo).toEqual(existingDocument.schoolInfo);
    expect(document.schoolHead).toEqual(existingDocument.schoolHead);
    expect(document.auditLogApiUrl).toBe(existingDocument.auditLogApiUrl);
    expect(document.feedbackApiUrl).toBe(existingDocument.feedbackApiUrl);
  });

  it("replaces array fields rather than merging their elements", () => {
    const registration = validateRegistration({
      ...validRegistration,
      customTags: ["new"],
    });
    const document = buildSchoolDocument(
      registration,
      { customTags: ["old", "retained?"] },
      "server-time",
    );

    expect(document.customTags).toEqual(["new"]);
  });
});

describe("workspace name meaning, registration date and badges", () => {
  it("trims the workspace name meaning and rejects one over 160 characters", () => {
    expect(validateRegistration({ ...validRegistration, projectNameMeaning: "  Electronic Data and Analytics Dashboard " }).projectNameMeaning)
      .toBe("Electronic Data and Analytics Dashboard");
    expect(() => validateRegistration({ ...validRegistration, projectNameMeaning: "x".repeat(161) })).toThrow("projectNameMeaning");
  });

  it("dates a brand-new school with today's Philippine date", () => {
    const document = buildSchoolDocument(validateRegistration(validRegistration), {}, "server-time", new Date("2026-12-01T17:30:00Z"));
    expect(document.registeredAt).toBe("2026-12-02");
  });

  it("never re-dates an existing school, even one that has no date yet", () => {
    const registration = validateRegistration(validRegistration);
    expect(buildSchoolDocument(registration, { name: "Old", registeredAt: "2024-06-03" }, "server-time").registeredAt).toBe("2024-06-03");
    expect(buildSchoolDocument(registration, { name: "Old" }, "server-time")).not.toHaveProperty("registeredAt");
  });

  it("accepts a supplied registration date and rejects impossible dates", () => {
    expect(validateRegistration({ ...validRegistration, registeredAt: "2024-06-03" }).registeredAt).toBe("2024-06-03");
    for (const registeredAt of ["2024-02-30", "06/03/2024", "2024-6-3", 20240603]) {
      expect(() => validateRegistration({ ...validRegistration, registeredAt })).toThrow("registeredAt");
    }
  });

  it("accepts known badges in catalog order and rejects unknown or duplicate badges", () => {
    expect(validateRegistration({ ...validRegistration, badges: ["top-performer", "newcomer"] }).badges).toEqual(["newcomer", "top-performer"]);
    expect(() => validateRegistration({ ...validRegistration, badges: ["gold-star"] })).toThrow("known badge IDs");
    expect(() => validateRegistration({ ...validRegistration, badges: ["newcomer", "newcomer"] })).toThrow("known badge IDs");
    expect(() => validateRegistration({ ...validRegistration, badges: "newcomer" })).toThrow("known badge IDs");
  });
});

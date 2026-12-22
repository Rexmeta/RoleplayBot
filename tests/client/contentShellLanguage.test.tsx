// @vitest-environment happy-dom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import { LeaveConfirmDialog } from "@/components/admin/contentEditor/sectionNavigation";

describe("content management shell language", () => {
  beforeEach(async () => { await i18n.changeLanguage("en"); });
  afterEach(async () => { cleanup(); await i18n.changeLanguage("ko"); });

  it("shows the default leave warning in English without an empty section name", () => {
    render(<LeaveConfirmDialog open onOpenChange={() => {}} onConfirm={() => {}} />);
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("Unsaved changes will be lost.");
    expect(dialog.textContent).not.toContain("''");
    expect(dialog.textContent).not.toMatch(/[가-힣]/);
  });
});

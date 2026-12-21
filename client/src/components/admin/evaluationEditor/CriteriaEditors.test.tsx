// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Dialog } from "@/components/ui/dialog";
import { DimensionEditor, type DimensionFormData } from "./CriteriaEditors";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const initialForm: DimensionFormData = {
  key: "clarity",
  name: "명확성",
  description: "",
  weight: 20,
  dimensionType: "standard",
  minScore: 1,
  maxScore: 10,
  icon: "Star",
  color: "#6366f1",
  isActive: true,
  scoringRubric: [],
  evaluationPrompt: "",
};

describe("evaluation dimension section editor", () => {
  it("navigates sections without dropping a draft and saves through the shared editor form", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSave = vi.fn();
    function Harness() {
      const [draft, setDraft] = useState(initialForm);
      return <Dialog open>
        <DimensionEditor
          isNew
          formData={draft}
          onChange={(next) => { setDraft(next); onChange(next); }}
          rubricOverview={{ positiveOverview: "", negativeOverview: "" }}
          onRubricOverviewChange={() => {}}
          presetColors={["#6366f1"]}
          pending={false}
          generating={false}
          onGenerate={() => {}}
          onClose={() => {}}
          onSave={onSave}
        />
      </Dialog>;
    }

    const view = render(<Harness />);
    const name = screen.getByRole("textbox", { name: /이름/ }) as HTMLInputElement;
    await user.clear(name);
    await user.type(name, "정확한 표현");
    await user.click(screen.getAllByRole("button", { name: /점수와 가중치/ })[0]);
    expect(screen.getByText("점수 범위")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: /기본 정보/ })[0]);
    expect((screen.getByRole("textbox", { name: /이름/ }) as HTMLInputElement).value).toBe("정확한 표현");
    expect(onChange).toHaveBeenCalled();

    fireEvent.submit(document.getElementById("evaluation-dimension-editor-form")!);
    expect(onSave).toHaveBeenCalledTimes(1);
    view.unmount();
  });
});

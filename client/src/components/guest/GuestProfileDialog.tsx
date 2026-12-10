import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GUEST_PROFILE_LIMITS, type GuestProfile } from "@shared/guestDemo";

interface Props {
  open: boolean;
  scenarioTitle: string;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSubmit: (profile: GuestProfile) => void;
}

// 체험을 시작하기 전에 방문자 정보를 받는다. 입력 정보는 체험 대화 호칭과 안내에만 쓴다.
export function GuestProfileDialog({ open, scenarioTitle, busy, error, onCancel, onSubmit }: Props) {
  const [name, setName] = useState("");
  const [organization, setOrganization] = useState("");
  const [contact, setContact] = useState("");
  const [consent, setConsent] = useState(false);
  const valid = name.trim().length > 0 && contact.trim().length >= 5 && consent;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || busy) return;
    onSubmit({ name: name.trim(), organization: organization.trim(), contact: contact.trim(), consent: true });
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !busy) onCancel(); }}>
      <DialogContent className="max-w-md" data-testid="guest-profile-dialog">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>체험 시작 전 정보 입력</DialogTitle>
            <DialogDescription>
              「{scenarioTitle}」 체험에 사용할 정보를 입력해 주세요. 입력한 이름으로 대화가 진행됩니다.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="guest-name">이름 (필수)</Label>
            <Input id="guest-name" value={name} onChange={e => setName(e.target.value)} maxLength={GUEST_PROFILE_LIMITS.name} autoComplete="name" disabled={busy} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="guest-organization">소속 (선택)</Label>
            <Input id="guest-organization" value={organization} onChange={e => setOrganization(e.target.value)} maxLength={GUEST_PROFILE_LIMITS.organization} autoComplete="organization" disabled={busy} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="guest-contact">이메일 또는 연락처 (필수)</Label>
            <Input id="guest-contact" value={contact} onChange={e => setContact(e.target.value)} maxLength={GUEST_PROFILE_LIMITS.contact} autoComplete="email" disabled={busy} />
          </div>
          <div className="flex items-start gap-2">
            <Checkbox id="guest-consent" checked={consent} onCheckedChange={value => setConsent(value === true)} disabled={busy} />
            <Label htmlFor="guest-consent" className="text-sm font-normal leading-snug">
              체험 진행과 이용 안내를 위해 입력한 정보를 사용하는 데 동의합니다. 음성과 라이브 아바타는 직접 시작할 때만 연결됩니다.
            </Label>
          </div>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>취소</Button>
            <Button type="submit" disabled={!valid || busy}>
              {busy && <Loader2 size={15} className="mr-2 animate-spin" aria-hidden="true" />}체험 시작
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

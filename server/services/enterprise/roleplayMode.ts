// Any unexpected flag value must also disable legacy providers.
export const protectedRoleplay = () =>
  process.env.ROLEPLAY_GATEWAY_ENABLED !== undefined &&
  process.env.ROLEPLAY_GATEWAY_ENABLED !== "false";

export function rejectLegacyRoleplay() {
  if (protectedRoleplay())
    throw Object.assign(new Error("Roleplay provider not authorized"), {
      status: 403,
    });
}

export function blockExternalVoice(socket: {
  close(code: number, reason: string): void;
}) {
  if (!protectedRoleplay()) return false;
  socket.close(1008, "Voice disabled by organization policy");
  return true;
}

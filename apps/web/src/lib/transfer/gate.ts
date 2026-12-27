import {
  confirmation,
  fingerprint,
  verifyConfirmation,
  type Link,
} from "./device-key";
import {
  deviceName,
  loadDevice,
  rememberDevice,
  revokeDevice,
  type Device,
} from "./devices";
import { TransferError } from "./file";
import type { Transport } from "./pipe";
import { deviceLabels } from "./protection";

export type Verification = {
  device: Device;
  fresh: boolean;
  label: string;
  local: boolean;
  remote: boolean;
};

const persistence = {
  load: loadDevice,
  save: rememberDevice,
  remove: revokeDevice,
};

// This gate alone handles application messages until each side has checked
// the transcript, proven key possession and acknowledged local persistence.
export class DeviceGate {
  private state: Verification;
  private sent = false;
  private saving = false;
  private ready = false;
  private peerReady = false;
  private opened = false;
  private stored = false;
  constructor(
    private readonly io: Transport,
    private readonly link: Link,
    saved: Device | undefined,
    private readonly emit: (value: Verification) => void,
    private readonly connected: (device: Device) => void,
    private readonly storage = persistence,
  ) {
    const device: Device = saved
      ? {
          id: saved.id,
          name: saved.name,
          client: saved.client,
          createdAt: saved.createdAt,
        }
      : {
          id: link.id,
          name: deviceLabels[link.client],
          client: link.client,
          createdAt: Date.now(),
        };
    this.state = {
      device,
      label: fingerprint(link.transcript),
      fresh: link.newDevice,
      local: false,
      remote: false,
    };
    this.io.signal.addEventListener("abort", this.rollback, { once: true });
    this.emit(this.state);
  }
  private rollback = () => {
    if (this.stored && !this.opened) {
      this.stored = false;
      void this.storage.remove(this.link.id).catch(() => {});
    }
  };
  private open() {
    if (!this.ready || !this.peerReady || this.opened || this.io.signal.aborted)
      return;
    this.opened = true;
    this.io.signal.removeEventListener("abort", this.rollback);
    this.connected(this.state.device);
  }
  private async persist() {
    if (
      this.saving ||
      !this.sent ||
      !this.state.remote ||
      this.io.signal.aborted
    )
      return;
    this.saving = true;
    if (this.link.newDevice) {
      await this.storage.save({
        ...this.state.device,
        key: this.link.key,
        ...(this.link.rendezvousKey
          ? { rendezvousKey: this.link.rendezvousKey }
          : {}),
      });
      this.stored = true;
    } else {
      await this.storage.load(this.link.id);
    }
    if (this.io.signal.aborted) return this.rollback();
    this.ready = true;
    this.io.send(JSON.stringify({ type: "device-ready" }));
    this.open();
  }
  async confirm(name: string) {
    if (this.state.local || this.io.signal.aborted) return;
    const device = { ...this.state.device, name: deviceName(name) };
    this.state = { ...this.state, device, local: true };
    this.emit(this.state);
    const proof = await confirmation(this.link);
    if (this.io.signal.aborted) return;
    this.sent = true;
    this.io.send(JSON.stringify({ type: "device-confirm", proof }));
    await this.persist();
  }
  async incoming(data: string) {
    const message = JSON.parse(data);
    if (this.io.signal.aborted) return;
    if (message?.type === "device-confirm" && !this.state.remote) {
      await verifyConfirmation(this.link, message.proof);
      if (this.io.signal.aborted) return;
      this.state = { ...this.state, remote: true };
      this.emit(this.state);
      await this.persist();
    } else if (
      message?.type === "device-ready" &&
      this.sent &&
      this.state.remote &&
      !this.peerReady
    ) {
      this.peerReady = true;
      this.open();
    } else throw new TransferError("设备确认步骤不匹配，已结束连接。");
  }
}

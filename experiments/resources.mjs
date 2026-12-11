import { readEdition } from '../edition/catalog.mjs';

function note(className, text) {
  const el = document.createElement('span');
  if (className) el.className = className;
  el.textContent = text;
  return el;
}

export class PlateJobs {
  #notify;
  #getHolder;
  #stamp = 0;
  #adapter = null;
  #image = null;
  #meta = null;
  #info = null;
  #edition = null;

  constructor(getHolder, notify) {
    this.#getHolder = getHolder;
    this.#notify = notify;
  }

  get image() {
    return this.#image;
  }

  get info() {
    return this.#info ? { ...this.#info } : null;
  }

  get currentName() {
    return this.#image && this.#meta?.edition === this.#edition ? this.#image.dataset.plate : '';
  }

  syncEdition(edition) {
    this.#edition = edition;
    this.#render();
  }

  async show(options, id) {
    const stamp = ++this.#stamp;
    const plate = readEdition(options.edition).plate;
    this.#info = { stage: 'loading', plate, profile: options.profile, edition: options.edition, id };
    this.#render();
    this.#notify('plate-request', this.info);
    try {
      this.#adapter ??= await import('../chunks/plate.mjs');
      const image = await this.#adapter.decodePlate(plate, options.profile, id);
      if (stamp !== this.#stamp) return;
      this.#image = image;
      this.#meta = { edition: options.edition, plate, profile: options.profile, id };
      this.#info.stage = 'decoded';
      this.#render();
      this.#notify('plate-ready', { ...this.info, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight });
    } catch {
      if (stamp !== this.#stamp) return;
      this.#info.stage = 'failed';
      this.#render();
      this.#notify('plate-error', this.info);
    }
  }

  cancel() {
    ++this.#stamp;
    this.#info = null;
    this.#meta = null;
    this.#image = null;
    this.#render();
  }

  proof() {
    if (this.#image && this.#meta?.edition === this.#edition) {
      const image = this.#adapter?.snapshotImage(this.#image);
      if (image) return { status: 'decoded', edition: this.#edition, ...image };
    }
    if (this.#info && this.#info.edition === this.#edition && this.#info.stage !== 'decoded') {
      return { status: 'pending', edition: this.#edition, plate: this.#info.plate, stage: this.#info.stage };
    }
    return null;
  }

  #render() {
    const holder = this.#getHolder();
    if (!holder) return;
    holder.replaceChildren();
    if (this.#image) {
      holder.append(this.#image);
      if (this.#meta && this.#meta.edition !== this.#edition) {
        const origin = readEdition(this.#meta.edition).label;
        holder.append(note('plate-badge', '上一版图版 · ' + origin + ' · 非当前版次'));
      }
    }
    if (this.#info?.stage === 'loading') {
      holder.append(note('plate-note', '正在读取图版 · ' + readEdition(this.#info.edition).label));
    } else if (this.#info?.stage === 'failed') {
      holder.append(note('plate-note', '未能打开图版，请重试'));
    }
    if (!this.#image && !this.#info) {
      holder.append(note('', '图版可从核样工具打开'));
    }
  }
}

export function collectCosts(rows, since) {
  const entries = rows.filter(row => row.end >= since);
  const totals = { plate: 0, module: 0 };
  for (const row of entries) totals[row.asset] += row.transfer;
  return {
    entries,
    bytes: totals.plate + totals.module,
    plateBytes: totals.plate,
    moduleBytes: totals.module,
    longest: Math.round(Math.max(0, ...entries.map(row => row.ms))),
  };
}

export function classifyBuild(manifest, entries) {
  const requested = new Set(entries.map(entry => entry.path.slice(1)));
  return Object.entries(manifest)
    .filter(([, spec]) => spec.loading === 'on demand')
    .map(([path, spec]) => ({
      path,
      requested: requested.has(path),
      sourceBytes: spec.bytes,
      gzip: spec.gzip,
    }));
}

export interface Attachment {
  name: string;
  /** In-fiction URL (`http://archive.thehum.invalid/...`) opened in ArchivePane by [VIEW]. */
  url: string;
}

export interface EmailItem {
  id: string;
  from: string;
  to?: string;
  /** Display date, already formatted by the caller (`9:17 PM` or `2002-03-14`). */
  date: string;
  subject: string;
  body: string;
  unread?: boolean;
  attachments?: Attachment[];
  /** A voicemail's words, shown at the top of the body. Already passed the filter. */
  transcript?: string;
  /** Header lines shown by [ VIEW HEADERS ]. The shell appends the last hop before it passes them in. */
  headers?: string[];
}

export interface FaxItem {
  id: string;
  title: string;
  sender: string;
  date: string;
  /** Same-origin path under the asset base, e.g. `/artefacts/fax/f1.png`. */
  imageSrc: string;
  alt?: string;
  unread?: boolean;
}

export type InboxTab = 'inbox' | 'fax';

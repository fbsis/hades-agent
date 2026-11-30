export interface AgendaWorkspace {
  id: string;
  name: string;
  color?: string;
  archived?: boolean;
}

export interface AgendaEvent {
  id: string;
  source?: string;
  workspace?: string;
  color?: string;
  title: string;
  start: string;
  end: string;
  location?: string;
  all_day?: boolean;
  description?: string;
  meeting_url?: string;
  organizer?: string;
  attendees?: string[];
  status?: string;
}

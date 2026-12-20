export interface Message {
  role: 'user' | 'ai';
  content: string;
  id: string;
  timestamp: number;
}

export interface DNAItem {
  id: string;
  content: string;
  type: 'snippet' | 'context' | 'rule';
}

export interface Template {
  id: string;
  name: string;
  description: string;
  code: string;
}

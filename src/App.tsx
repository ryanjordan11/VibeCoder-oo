import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Mic, MicOff, Play, Square, Sparkles, Layers, Code2, MessageSquare, Pin, Trash2, GripVertical } from 'lucide-react';
import { ai, LIVE_MODEL, TEXT_MODEL } from './services/gemini';
import { Message, DNAItem, Template } from './types';
import { LiveServerMessage, Modality } from "@google/genai";
import { AudioRecorder, AudioStreamPlayer } from './utils/audio';

// Audio Context Singleton
let audioContext: AudioContext | null = null;

export default function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<string>('Disconnected');
  const [selectedModel, setSelectedModel] = useState<string>(LIVE_MODEL);
  const [volume, setVolume] = useState(0);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [dnaItems, setDnaItems] = useState<DNAItem[]>([
    { id: 'init-1', content: 'Project: Vibe Coder', type: 'context' },
    { id: 'init-2', content: 'Stack: React + Vite + Tailwind', type: 'context' },
  ]);

  const addLog = (msg: string) => {
    setLogs(prev => [`[${new Date().toLocaleTimeString()}] ${msg}`, ...prev].slice(0, 50));
  };
  const [code, setCode] = useState('// Start coding or select a template...');
  const [activePanel, setActivePanel] = useState<'chat' | 'templates'>('chat');
  
  // Refs
  const sessionRef = useRef<any>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const audioPlayerRef = useRef<AudioStreamPlayer | null>(null);
  const audioRecorderRef = useRef<AudioRecorder | null>(null);

  // Scroll to bottom of chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Initialize Audio Context on user interaction (handled in toggleRecording)
  const getAudioContext = () => {
    if (!audioContext) {
      audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 24000, // Try to request 24k, but browser might ignore
      });
    }
    return audioContext;
  };

  const toggleRecording = async () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  const startRecording = async () => {
    try {
      setConnectionStatus('Initializing Audio...');
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      // Initialize Player
      if (!audioPlayerRef.current) {
        audioPlayerRef.current = new AudioStreamPlayer(ctx);
      }
      audioPlayerRef.current.reset();

      setConnectionStatus('Connecting to Gemini...');
      setIsRecording(true);
      
      // Connect to Gemini Live
      addLog(`Connecting to model: ${selectedModel}`);
      const session = await ai.live.connect({
        model: selectedModel,
        callbacks: {
          onopen: () => {
            console.log("Gemini Live connected");
            addLog("Gemini Live connected");
            setIsConnected(true);
            setConnectionStatus('Connected');
          },
          onmessage: async (message: LiveServerMessage) => {
            // Handle audio output
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              const binaryString = atob(base64Audio);
              const len = binaryString.length;
              const bytes = new Uint8Array(len);
              for (let i = 0; i < len; i++) {
                bytes[i] = binaryString.charCodeAt(i);
              }
              audioPlayerRef.current?.add16BitPCM(bytes.buffer);
            }
            
            // Handle text/transcript if available
            const text = message.serverContent?.modelTurn?.parts[0]?.text;
            if (text) {
               console.log("Received text:", text);
               addLog(`Received text: ${text.substring(0, 50)}...`);
            }
            
            if (message.serverContent?.turnComplete) {
               addLog("Turn complete");
            }
          },
          onclose: () => {
            console.log("Gemini Live disconnected");
            addLog("Gemini Live disconnected");
            setIsConnected(false);
            setIsRecording(false);
            setConnectionStatus('Disconnected');
          },
          onerror: (err) => {
            console.error("Gemini Live error:", err);
            addLog(`Gemini Live error: ${err}`);
            setIsConnected(false);
            setIsRecording(false);
            setConnectionStatus('Error: ' + String(err));
          }
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: "Zephyr" } },
          },
          systemInstruction: {
            parts: [{ text: "You are a helpful coding assistant. You can write code and explain concepts. When you write code, please say 'Here is the code' and then dictate it clearly." }]
          }
        },
      });

      sessionRef.current = session;

      // Initialize Recorder
      setConnectionStatus('Starting Microphone...');
      addLog('Starting microphone...');
      audioRecorderRef.current = new AudioRecorder(ctx, (base64Data) => {
        if (sessionRef.current) {
          sessionRef.current.sendRealtimeInput({
            media: {
              mimeType: "audio/pcm;rate=16000",
              data: base64Data
            }
          });
        }
      }, (vol) => {
        setVolume(vol);
      });

      await audioRecorderRef.current.start();
      setConnectionStatus('Listening');
      addLog('Microphone started');

    } catch (err) {
      console.error("Failed to start recording:", err);
      addLog(`Error starting recording: ${err}`);
      setIsRecording(false);
      setIsConnected(false);
      setConnectionStatus('Failed: ' + String(err));
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    setIsConnected(false);
    setConnectionStatus('Disconnected');
    
    if (audioRecorderRef.current) {
      audioRecorderRef.current.stop();
    }
    
    if (sessionRef.current) {
      // sessionRef.current.close(); 
      sessionRef.current = null;
    }
    
    if (audioPlayerRef.current) {
      audioPlayerRef.current.reset();
    }
  };

  const handleSendMessage = async () => {
    if (!input.trim()) return;

    const newMessage: Message = {
      role: 'user',
      content: input,
      id: Date.now().toString(),
      timestamp: Date.now()
    };

    setMessages(prev => [...prev, newMessage]);
    setInput('');

    // Use standard generateContent for text chat
    try {
      const response = await ai.models.generateContent({
        model: TEXT_MODEL, // Fast model for text
        contents: input,
      });
      
      const aiResponse: Message = {
        role: 'ai',
        content: response.text || "I couldn't generate a response.",
        id: (Date.now() + 1).toString(),
        timestamp: Date.now()
      };
      setMessages(prev => [...prev, aiResponse]);
    } catch (e) {
      console.error(e);
      const errorMsg: Message = {
        role: 'ai',
        content: "Sorry, I encountered an error.",
        id: (Date.now() + 1).toString(),
        timestamp: Date.now()
      };
      setMessages(prev => [...prev, errorMsg]);
    }
  };

  const addToDNA = (content: string) => {
    setDnaItems(prev => [...prev, {
      id: Date.now().toString(),
      content,
      type: 'context'
    }]);
  };

  const removeFromDNA = (id: string) => {
    setDnaItems(prev => prev.filter(item => item.id !== id));
  };

  const handleDragStart = (e: React.DragEvent, templateCode: string) => {
    e.dataTransfer.setData('text/plain', templateCode);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const droppedCode = e.dataTransfer.getData('text/plain');
    if (droppedCode) {
      setCode(prev => prev + '\n\n' + droppedCode);
    }
  };

  const templates: Template[] = [
    { id: '1', name: 'React Component', description: 'Functional component with props', code: 'export function Component(props) {\n  return <div>{props.children}</div>;\n}' },
    { id: '2', name: 'UseState Hook', description: 'State initialization', code: 'const [state, setState] = useState(initialValue);' },
    { id: '3', name: 'UseEffect Hook', description: 'Side effect setup', code: 'useEffect(() => {\n  // effect\n  return () => { /* cleanup */ };\n}, [dependencies]);' },
  ];

  return (
    <div className="flex h-screen w-full bg-white text-slate-900 font-sans overflow-hidden">
      
      {/* Sidebar / DNA Panel */}
      <div className="w-64 bg-[var(--sidebar-bg)] border-r border-[var(--border-color)] flex flex-col">
        <div className="panel-header">
          <span>Project DNA</span>
          <Layers size={14} />
        </div>
        
        <div id="dna-panel" className="flex-1 p-3 overflow-y-auto">
          {dnaItems.length === 0 && (
            <div className="text-xs text-gray-400 text-center mt-10">
              Pin important context here to guide the AI.
            </div>
          )}
          <AnimatePresence>
            {dnaItems.map(item => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="dna-card group"
              >
                {item.content}
                <button 
                  onClick={() => removeFromDNA(item.id)}
                  className="delete-pin"
                >
                  <Trash2 size={12} />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        <div className="p-3 border-t border-[var(--border-color)]">
          <div className="text-[10px] font-bold text-gray-400 uppercase mb-2">Templates</div>
          <div className="space-y-2">
            {templates.map(t => (
              <div 
                key={t.id}
                draggable
                onDragStart={(e) => handleDragStart(e, t.code)}
                className="p-2 bg-white border border-[var(--border-color)] rounded text-xs cursor-grab active:cursor-grabbing hover:border-[var(--accent-blue)] transition-colors flex items-center gap-2"
              >
                <GripVertical size={12} className="text-gray-400" />
                <div>
                  <div className="font-medium">{t.name}</div>
                  <div className="text-[10px] text-gray-500">{t.description}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        
        {/* Header */}
        <header className="h-12 border-b border-[var(--border-color)] flex items-center justify-between px-4 bg-white">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-black rounded-lg flex items-center justify-center text-white font-bold">V</div>
            <span className="font-bold text-sm">Vibe Coder</span>
            <span className="text-xs px-2 py-0.5 bg-gray-100 rounded-full text-gray-500">Preview</span>
          </div>
          
          <div className="flex items-center gap-3">
            <select 
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="text-xs border border-gray-200 rounded-md px-2 py-1 bg-gray-50 text-gray-700 focus:outline-none focus:border-[var(--accent-blue)]"
              disabled={isRecording}
            >
              <option value="gemini-2.5-flash-native-audio-preview-09-2025">Gemini 2.5 Flash (Audio Preview)</option>
              <option value="gemini-2.0-flash-exp">Gemini 2.0 Flash Exp</option>
            </select>

            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${isRecording ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-gray-50 text-gray-600 border border-gray-200'}`}>
              {isRecording ? (
                <>
                  <div className="w-2 h-2 bg-red-500 rounded-full recording-pulse" style={{ transform: `scale(${1 + volume})` }} />
                  {connectionStatus}
                </>
              ) : (
                <>
                  <div className="w-2 h-2 bg-gray-400 rounded-full" />
                  {connectionStatus}
                </>
              )}
            </div>
            
            <button 
              onClick={toggleRecording}
              className={`p-2 rounded-full transition-all ${isRecording ? 'bg-red-500 text-white shadow-lg shadow-red-200' : 'bg-black text-white hover:bg-gray-800'}`}
            >
              {isRecording ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
            
            <button
              onClick={() => setShowLogs(!showLogs)}
              className="text-xs text-gray-400 hover:text-gray-600 underline ml-2"
            >
              {showLogs ? 'Hide Logs' : 'Logs'}
            </button>
          </div>
        </header>
        
        {showLogs && (
          <div className="h-32 bg-gray-900 text-green-400 font-mono text-[10px] p-2 overflow-y-auto border-b border-gray-800">
            {logs.map((log, i) => <div key={i}>{log}</div>)}
          </div>
        )}

        {/* Workspace */}
        <div className="flex-1 flex overflow-hidden">
          
          {/* Chat Panel */}
          <div className="w-96 flex flex-col border-r border-[var(--border-color)] bg-[var(--sidebar-bg)]">
            <div className="panel-header">
              <span>Conversation</span>
              <MessageSquare size={14} />
            </div>
            
            <div id="chat-history" className="flex-1 p-4 overflow-y-auto">
              {messages.length === 0 && (
                <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-2">
                  <Sparkles size={24} />
                  <p className="text-xs">Start a conversation or use voice mode</p>
                </div>
              )}
              {messages.map((msg) => (
                <motion.div 
                  key={msg.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`chat-msg ${msg.role === 'ai' ? 'msg-ai' : 'msg-user'}`}
                >
                  <div className="flex items-center gap-2 mb-1 px-1">
                    <span className="text-[10px] font-bold uppercase text-gray-500">{msg.role}</span>
                    <span className="text-[10px] text-gray-400">{new Date(msg.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <div className="msg-bubble">
                    {msg.content}
                    {msg.role === 'ai' && (
                      <button 
                        onClick={() => addToDNA(msg.content)}
                        className="pin-btn"
                      >
                        <Pin size={10} /> Pin to DNA
                      </button>
                    )}
                  </div>
                </motion.div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <div className="p-3 bg-white border-t border-[var(--border-color)]">
              <div className="relative">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                  placeholder="Type a message..."
                  className="w-full pl-3 pr-10 py-2 text-sm border border-[var(--border-color)] rounded-lg focus:outline-none focus:border-[var(--accent-blue)] transition-colors"
                />
                <button 
                  onClick={handleSendMessage}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-[var(--accent-blue)]"
                >
                  <Play size={14} fill="currentColor" />
                </button>
              </div>
            </div>
          </div>

          {/* Code Editor Area */}
          <div className="flex-1 flex flex-col bg-white">
            <div className="panel-header">
              <span>Editor</span>
              <Code2 size={14} />
            </div>
            <div className="flex-1 relative">
              <textarea
                id="code-editor"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onDrop={handleDrop}
                onDragOver={(e) => e.preventDefault()}
                spellCheck={false}
              />
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

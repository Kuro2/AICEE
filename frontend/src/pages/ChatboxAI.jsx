import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Shield, Send, User, Bot, Home, Menu, X, Sparkles,
  AlertCircle, CheckCircle, Info, Paperclip, File, Trash2,
} from 'lucide-react';
import { chatAPI, uploadAPI, authAPI } from '@/services/api';

const DEFAULT_WELCOME_MESSAGE = {
  id: 'welcome',
  type: 'ai',
  text: 'Xin chào! Tôi là trợ lý AI của **AICEE** 🛡️\n\nTôi có thể giúp bạn:\n🔗 Kiểm tra độ an toàn website\n📧 Phân tích email lừa đảo\n📱 Xác minh số điện thoại\n🛡️ Tư vấn an ninh mạng\n📁 Phân tích file\n\nHãy gửi nội dung cần kiểm tra cho tôi!',
  status: 'info',
  timestamp: new Date(),
};

// Lấy hoặc tạo session ID bền vững (theo người dùng hoặc guest)
const getSessionId = () => {
  const currentUser = authAPI.getCurrentUser();
  if (currentUser && (currentUser.id || currentUser._id)) {
    return `user-${currentUser.id || currentUser._id}`;
  }
  let guestSid = localStorage.getItem('aicee_guest_session_id');
  if (!guestSid) {
    guestSid = `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem('aicee_guest_session_id', guestSid);
  }
  return guestSid;
};

const ChatboxAI = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [sessionId] = useState(() => getSessionId());
  const [messages, setMessages] = useState(() => {
    const saved = localStorage.getItem('aicee_chat_history_' + getSessionId());
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((m) => ({
            ...m,
            timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
          }));
        }
      } catch (e) {
        console.error('Lỗi đọc cache chat:', e);
      }
    }
    return [DEFAULT_WELCOME_MESSAGE];
  });
  const [inputText, setInputText] = useState(location.state?.initialPrompt || '');
  const [isTyping, setIsTyping] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [error, setError] = useState(null);
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  const formatTime = (ts) => {
    if (!ts) return '';
    try {
      const d = ts instanceof Date ? ts : new Date(ts);
      return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  // Tải lịch sử chat từ Backend (MongoDB)
  useEffect(() => {
    let isMounted = true;
    const fetchHistory = async () => {
      try {
        const res = await chatAPI.getHistory(sessionId);
        if (isMounted && res.success && res.data && Array.isArray(res.data.history) && res.data.history.length > 0) {
          const formatted = res.data.history.map((m) => ({
            ...m,
            timestamp: m.timestamp ? new Date(m.timestamp) : new Date(),
          }));
          setMessages(formatted);
          localStorage.setItem('aicee_chat_history_' + sessionId, JSON.stringify(formatted));
        }
      } catch (err) {
        console.warn('Chưa thể tải lịch sử từ máy chủ, dùng cache máy khách:', err.message);
      }
    };

    fetchHistory();
    return () => { isMounted = false; };
  }, [sessionId]);

  // Tự động lưu trữ lịch sử tin nhắn vào localStorage khi có thay đổi
  useEffect(() => {
    if (messages && messages.length > 0 && !(messages.length === 1 && messages[0].id === 'welcome')) {
      localStorage.setItem('aicee_chat_history_' + sessionId, JSON.stringify(messages));
    }
  }, [messages, sessionId]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
    }
  }, [inputText]);

  const readFilePreview = (file) => {
    return new Promise((resolve) => {
      if (!file.type.startsWith('image/')) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 800;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.onerror = () => resolve(e.target.result);
        img.src = e.target.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  };

  const handleFileSelect = async (e) => {
    const rawFiles = Array.from(e.target.files);
    if (rawFiles.length === 0) return;

    const fileDataPromises = rawFiles.map(async (file) => {
      const preview = await readFilePreview(file);
      return {
        file,
        name: file.name,
        type: file.type,
        size: file.size,
        preview,
      };
    });

    const fileData = await Promise.all(fileDataPromises);
    setSelectedFiles((prev) => [...prev, ...fileData]);
    // Reset input để có thể chọn lại cùng file
    e.target.value = '';
  };

  const removeFile = (index) => {
    setSelectedFiles((prev) => {
      const next = [...prev];
      next.splice(index, 1);
      return next;
    });
  };

  const handleSendMessage = async () => {
    if (!inputText.trim() && selectedFiles.length === 0) return;
    setError(null);

    const userMessage = {
      id: Date.now(),
      type: 'user',
      text: inputText,
      files: selectedFiles.length > 0 ? selectedFiles.map(f => ({ name: f.name, type: f.type, size: f.size, preview: f.preview, file: f.file })) : null,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    const currentInput = inputText;
    const currentFiles = [...selectedFiles];
    setInputText('');
    setSelectedFiles([]);
    setIsTyping(true);

    try {
      let aiResponse;

      if (currentFiles && currentFiles.length > 0) {
        // Upload files và phân tích kèm sessionId để lưu vĩnh viễn vào MongoDB
        const fileList = currentFiles.map((f) => f.file);
        const previews = currentFiles.map((f) => f.preview || '');
        const result = await uploadAPI.analyze(fileList, sessionId, currentInput, previews);

        if (result.success) {
          const combined = result.data.analyses?.length === 1 ? result.data.analyses[0].text : result.data.analyses.map((a) => `**${a.fileName}**:\n${a.text}`).join('\n\n---\n\n');
          aiResponse = {
            id: result.data.aiMessage?.id,
            text: combined,
            status: result.data.overallStatus,
            recommendations: result.data.recommendations || [],
          };
          if (result.data.userMessage?.id) {
            userMessage.id = result.data.userMessage.id;
          }
        } else {
          throw new Error(result.message || 'Lỗi phân tích file');
        }
      } else {
        // Gửi text tới AI
        const result = await chatAPI.send(currentInput, sessionId);
        if (result.success) {
          aiResponse = result.data;
        } else {
          throw new Error(result.message);
        }
      }

      const aiMessage = {
        id: aiResponse.id || (Date.now() + 1),
        type: 'ai',
        text: aiResponse.message || aiResponse.text || '',
        status: aiResponse.status || 'info',
        recommendations: aiResponse.recommendations || [],
        timestamp: new Date(),
      };
      setMessages((prev) => {
        const updated = prev.map((m) => (m.id === userMessage.id ? { ...userMessage } : m));
        return [...updated, aiMessage];
      });
    } catch (err) {
      if (err.data && err.data.isLimitReached) {
        setMessages((prev) => [
          ...prev,
          {
            id: prev.length + 2,
            type: 'ai',
            text: `⚠️ **Giới hạn gói cước:**\n${err.message}`,
            action: { label: 'Nâng cấp Gói cước', to: '/pricing' },
            status: 'warning',
            timestamp: new Date(),
          },
        ]);
      } else if (err.message && err.message.includes('401') || (err.data && err.data.message === 'Vui lòng đăng nhập để sử dụng tính năng Quét.')) {
        setMessages((prev) => [
          ...prev,
          {
            id: prev.length + 2,
            type: 'ai',
            text: '🔒 **Yêu cầu đăng nhập:**\nBạn cần đăng nhập tài khoản (miễn phí) để trò chuyện với tôi và sử dụng tính năng quét rủi ro.',
            action: { label: 'Đi tới Đăng nhập', to: '/login' },
            status: 'warning',
            timestamp: new Date(),
          },
        ]);
      } else {
        setError('Không thể kết nối tới server. Vui lòng thử lại.');
        setMessages((prev) => [
          ...prev,
          {
            id: prev.length + 2,
            type: 'ai',
            text: '❌ Xin lỗi, tôi gặp sự cố kết nối. Vui lòng thử lại sau.',
            status: 'info',
            timestamp: new Date(),
          },
        ]);
      }
    } finally {
      setIsTyping(false);
    }
  };

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const clearChat = () => {
    chatAPI.clearHistory(sessionId).catch(() => {});
    localStorage.removeItem('aicee_chat_history_' + sessionId);
    setMessages([
      {
        id: 'welcome-reset',
        type: 'ai',
        text: 'Cuộc trò chuyện đã được làm mới. Tôi có thể giúp gì cho bạn? 🛡️',
        status: 'info',
        timestamp: new Date(),
      },
    ]);
  };

  const quickActions = [
    { icon: '🔗', text: 'Kiểm tra website', prompt: 'Kiểm tra website này: ' },
    { icon: '📧', text: 'Phân tích email', prompt: 'Phân tích email lừa đảo: ' },
    { icon: '📱', text: 'Xác minh số điện thoại', prompt: 'Xác minh số điện thoại: ' },
    { icon: '🛡️', text: 'Mẹo bảo vệ an toàn', prompt: 'Cho tôi các mẹo bảo vệ an toàn trực tuyến' },
    { icon: '📋', text: 'Tôi bị lừa đảo?', prompt: 'Tôi vừa nhận được tin nhắn đáng ngờ, phải làm gì?' },
  ];

  const getStatusIcon = (status) => {
    switch (status) {
      case 'safe': return <CheckCircle className="w-4 h-4 text-green-400" />;
      case 'warning': return <AlertCircle className="w-4 h-4 text-yellow-400" />;
      case 'danger': return <AlertCircle className="w-4 h-4 text-red-400" />;
      default: return <Info className="w-4 h-4 text-cyan-400" />;
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'safe': return 'border-green-500/30 bg-green-500/5';
      case 'warning': return 'border-yellow-500/30 bg-yellow-500/5';
      case 'danger': return 'border-red-500/30 bg-red-500/5';
      default: return 'border-white/10 bg-white/10';
    }
  };

  const getStatusLabel = (status) => {
    const labels = {
      safe: 'Ít dấu hiệu rủi ro (Tham khảo)',
      warning: 'Cảnh giác — Cần xác minh thêm',
      danger: 'Rủi ro cao — Nghi lừa đảo',
      info: 'Thông tin / Chưa đủ dữ liệu'
    };
    return labels[status] || 'Thông tin / Chưa đủ dữ liệu';
  };

    // Helper render inline code and bold text
  const renderInline = (str) => {
    const codeParts = str.split(/(`[^`]+`)/g);
    return codeParts.map((codePart, idx) => {
      if (codePart.startsWith('`') && codePart.endsWith('`')) {
        return (
          <code key={idx} className="px-1.5 py-0.5 mx-0.5 rounded bg-black/40 text-cyan-300 font-mono text-[12px] border border-cyan-500/20">
            {codePart.slice(1, -1)}
          </code>
        );
      }
      const boldParts = codePart.split(/\*\*(.*?)\*\*/g);
      return boldParts.map((part, j) =>
        j % 2 === 1 ? <strong key={`${idx}-${j}`} className="font-semibold text-white">{part}</strong> : part
      );
    });
  };

  // Render markdown-like formatting (headings, badges, bullets, bold, code)
  const renderText = (text) => {
    if (!text) return null;
    const lines = text.split('\n');

    return lines.map((rawLine, i) => {
      const line = rawLine.trim();

      // Heading 3 / Heading 2 (### or ##)
      if (line.startsWith('### ') || line.startsWith('## ')) {
        const headingText = line.replace(/^(###|##)\s*/, '');
        const headingLower = headingText.toLowerCase();

        if (headingLower.includes('cách thức') || headingLower.includes('cơ sở') || headingLower.includes('tại sao') || headingLower.startsWith('1.')) {
          return (
            <div key={i} className="flex items-center gap-2 mt-3.5 mb-2 pb-1.5 border-b border-cyan-500/30 text-cyan-300 font-bold text-sm tracking-wide">
              <span className="flex-shrink-0 w-6 h-6 rounded-md bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-xs">⚙️</span>
              <span>{headingText}</span>
            </div>
          );
        }

        if (headingLower.includes('dấu hiệu') || headingLower.includes('đáng ngờ') || headingLower.includes('giới hạn') || headingLower.includes('hạn chế') || headingLower.startsWith('2.') || headingLower.startsWith('3.')) {
          return (
            <div key={i} className="flex items-center gap-2 mt-3.5 mb-2 pb-1.5 border-b border-amber-500/30 text-amber-300 font-bold text-sm tracking-wide">
              <span className="flex-shrink-0 w-6 h-6 rounded-md bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-xs">🔍</span>
              <span>{headingText}</span>
            </div>
          );
        }

        if (headingLower.includes('biện pháp') || headingLower.includes('phòng tránh') || headingLower.includes('nên làm') || headingLower.includes('khuyến nghị') || headingLower.startsWith('4.')) {
          return (
            <div key={i} className="flex items-center gap-2 mt-3.5 mb-2 pb-1.5 border-b border-emerald-500/30 text-emerald-300 font-bold text-sm tracking-wide">
              <span className="flex-shrink-0 w-6 h-6 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-xs">🛡️</span>
              <span>{headingText}</span>
            </div>
          );
        }

        return (
          <div key={i} className="mt-3 mb-1.5 text-white font-bold text-sm">
            {renderInline(headingText)}
          </div>
        );
      }

      // Divider line
      if (line === '---' || line === '___') {
        return <hr key={i} className="my-2.5 border-white/10" />;
      }

      // Bullet list item
      if (line.startsWith('• ') || line.startsWith('- ') || line.startsWith('* ')) {
        const itemContent = line.slice(2).trim();
        return (
          <div key={i} className="flex items-start gap-2 py-0.5 pl-1 text-[13px] text-gray-200">
            <span className="text-cyan-400 font-bold text-xs mt-0.5 flex-shrink-0">•</span>
            <div className="leading-relaxed flex-1">{renderInline(itemContent)}</div>
          </div>
        );
      }

      if (!line) {
        return <div key={i} className="h-1.5" />;
      }

      return (
        <div key={i} className="text-[13px] leading-relaxed text-gray-200">
          {renderInline(line)}
        </div>
      );
    });
  };

  return (
    <div className="h-screen flex flex-col bg-[#050505] selection:bg-cyan-500/30 relative overflow-hidden">
      {/* ── Header ── */}
      <header className="bg-slate-950/80 border-b border-white/10 backdrop-blur-2xl flex-shrink-0 z-20">
        <div className="container mx-auto px-4 py-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <button
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="md:hidden text-white p-1 rounded"
              >
                {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>

              <Link to="/" className="flex items-center space-x-2.5 group">
                <div className="relative">
                  <div className="absolute inset-0 bg-cyan-500/30 blur-md rounded-full group-hover:bg-cyan-500/50 transition-colors" />
                  <img src="/logo-aicee.png" alt="AICEE" className="w-9 h-9 object-contain relative z-10" />
                </div>
                <div>
                  <h1 className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5">
                    AICEE AI Assistant
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/30">
                      Gemini AI
                    </span>
                  </h1>
                  <div className="flex items-center space-x-1.5">
                    <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" />
                    <p className="text-[11px] text-gray-400">Trực tuyến 24/7</p>
                  </div>
                </div>
              </Link>
            </div>

            <div className="flex items-center space-x-2">
              <button
                onClick={clearChat}
                className="flex items-center space-x-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 hover:text-white rounded-xl transition-all text-xs font-semibold"
                title="Làm mới cuộc trò chuyện"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Làm mới</span>
              </button>
              <button
                onClick={() => navigate('/')}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 bg-gradient-to-r from-cyan-500/10 to-blue-500/10 hover:from-cyan-500/20 hover:to-blue-500/20 border border-cyan-500/30 text-cyan-300 rounded-xl transition-all text-xs font-semibold"
                data-testid="chatbox-home-btn"
              >
                <Home className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Trang chủ</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ── Error Banner ── */}
      {error && (
        <div className="bg-red-900/30 border-b border-red-700/50 px-4 py-2 text-red-300 text-sm text-center flex items-center justify-center space-x-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
          <button onClick={() => setError(null)} className="ml-2 text-red-400 hover:text-red-300">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* ── Main Layout ── */}
      <div className="flex-1 overflow-hidden flex min-h-0">
        {/* Sidebar */}
        <aside
          className={`${
            isMobileMenuOpen ? 'block' : 'hidden'
          } md:block w-full md:w-60 bg-white/5 backdrop-blur-md border-r border-white/10 p-4 overflow-y-auto flex-shrink-0`}
        >
          <h3 className="text-white font-semibold mb-4 flex items-center space-x-2 text-sm">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>Gợi ý nhanh</span>
          </h3>
          <div className="space-y-2">
            {quickActions.map((action, index) => (
              <button
                key={index}
                onClick={() => {
                  setInputText(action.prompt);
                  setIsMobileMenuOpen(false);
                  textareaRef.current?.focus();
                }}
                className="w-full text-left px-3 py-2.5 bg-white/5 backdrop-blur-md hover:bg-white/10 border border-white/10 hover:border-cyan-500/40 rounded-lg text-gray-300 transition-all flex items-center space-x-2 group text-sm"
              >
                <span className="text-lg flex-shrink-0">{action.icon}</span>
                <span className="group-hover:text-cyan-400 transition-colors leading-tight">{action.text}</span>
              </button>
            ))}
          </div>

          <div className="mt-6 p-3 bg-gradient-to-br from-cyan-500/10 to-blue-500/10 border border-cyan-500/20 rounded-lg">
            <div className="flex items-center space-x-2 mb-1.5">
              <Shield className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-cyan-400 text-xs font-semibold">Mẹo</span>
            </div>
            <p className="text-gray-400 text-xs leading-relaxed">
              Gửi link, email hoặc số điện thoại để AI kiểm tra ngay lập tức.
            </p>
          </div>
        </aside>

        {/* Main Chat Area */}
        <main className="flex-1 flex flex-col min-w-0">
          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`flex items-start space-x-3 max-w-3xl ${
                    message.type === 'user' ? 'flex-row-reverse space-x-reverse' : ''
                  }`}
                >
                  {/* Avatar */}
                  <div
                    className={`flex-shrink-0 w-9 h-9 rounded-full flex items-center justify-center ${
                      message.type === 'user'
                        ? 'bg-gradient-to-br from-cyan-500 to-blue-500'
                        : 'bg-gradient-to-br from-purple-500 to-pink-500'
                    }`}
                  >
                    {message.type === 'user' ? (
                      <User className="w-4 h-4 text-white" />
                    ) : (
                      <Bot className="w-4 h-4 text-white" />
                    )}
                  </div>

                  {/* Bubble */}
                  <div
                    className={`px-4 py-3 rounded-2xl max-w-full ${
                      message.type === 'user'
                        ? 'bg-gradient-to-br from-cyan-500 to-blue-500 text-white'
                        : `border ${getStatusColor(message.status)} text-gray-200`
                    }`}
                  >
                    {/* Status badge — hiển thị trên các phản hồi phân tích */}
                    {message.type === 'ai' && message.status && message.id !== 'welcome' && message.id !== 'welcome-reset' && (
                      <div className="flex items-center space-x-2 mb-2 pb-2 border-b border-white/10/50">
                        {getStatusIcon(message.status)}
                        <span className="text-xs font-bold uppercase tracking-wider">
                          {getStatusLabel(message.status)}
                        </span>
                      </div>
                    )}

                    {/* File attachments */}
                    {message.files && message.files.length > 0 && (
                      <div className="mb-3 space-y-2">
                        {message.files.map((fileData, idx) => {
                          const imgSrc = fileData.preview
                            ? (fileData.preview.startsWith('http') || fileData.preview.startsWith('data:')
                                ? fileData.preview
                                : `http://localhost:5000${fileData.preview}`)
                            : null;
                          return imgSrc ? (
                            <div key={idx} className="space-y-1">
                              <img
                                src={imgSrc}
                                alt={fileData.name}
                                className="max-w-xs max-h-64 rounded-xl border border-white/20 object-contain bg-black/40 shadow-lg"
                              />
                              <p className="text-[11px] opacity-75 truncate max-w-xs">{fileData.name}</p>
                            </div>
                          ) : (
                            <div
                              key={idx}
                              className="flex items-center space-x-2 bg-white/10 px-3 py-2 rounded-lg text-sm"
                            >
                              <File className="w-4 h-4 flex-shrink-0" />
                              <span className="truncate">{fileData.name}</span>
                              <span className="opacity-70 flex-shrink-0">
                                ({(fileData.size / 1024).toFixed(1)} KB)
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Text */}
                    {message.text && (
                      <div className="space-y-1 text-sm leading-relaxed">
                        {renderText(message.text)}
                      </div>
                    )}

                    {/* Recommendations */}
                    {message.recommendations && message.recommendations.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-white/10/50">
                        <p className="text-xs text-gray-400 font-semibold mb-1.5">💡 Khuyến nghị:</p>
                        <ul className="space-y-1">
                          {message.recommendations.map((r, i) => (
                            <li key={i} className="text-xs text-gray-300 flex items-start space-x-1">
                              <span className="text-cyan-400 flex-shrink-0">•</span>
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Action Button */}
                    {message.action && (
                      <div className="mt-4">
                        <Link 
                          to={message.action.to} 
                          className="inline-block px-4 py-2 bg-gradient-to-r from-cyan-500 to-blue-500 text-white rounded-lg hover:from-cyan-400 hover:to-blue-400 font-medium transition shadow"
                        >
                          {message.action.label}
                        </Link>
                      </div>
                    )}

                    <span className="text-xs opacity-50 mt-2 block">
                      {formatTime(message.timestamp)}
                    </span>
                  </div>
                </div>
              </div>
            ))}

            {/* Typing indicator */}
            {isTyping && (
              <div className="flex justify-start">
                <div className="flex items-start space-x-3">
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center flex-shrink-0">
                    <Bot className="w-4 h-4 text-white" />
                  </div>
                  <div className="px-4 py-3 bg-white/10 rounded-2xl border border-white/10">
                    <div className="flex space-x-1.5 items-center h-4">
                      <div className="w-2 h-2 bg-cyan-400 rounded-full animate-bounce" />
                      <div className="w-2 h-2 bg-cyan-400 rounded-full animate-bounce [animation-delay:0.15s]" />
                      <div className="w-2 h-2 bg-cyan-400 rounded-full animate-bounce [animation-delay:0.3s]" />
                    </div>
                  </div>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* ── Input Area ── */}
          <div className="border-t border-white/10 bg-white/5/70 p-4 flex-shrink-0">
            <div className="max-w-4xl mx-auto">
              {/* File Preview */}
              {selectedFiles.length > 0 && (
                <div className="mb-3 flex flex-wrap gap-2">
                  {selectedFiles.map((fileData, idx) => (
                    <div key={idx} className="relative group">
                      {fileData.preview ? (
                        <div className="relative">
                          <img
                            src={fileData.preview}
                            alt={fileData.name}
                            className="w-16 h-16 object-cover rounded-lg border-2 border-white/10"
                          />
                          <button
                            onClick={() => removeFile(idx)}
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center space-x-2 bg-white/10 border border-white/10 px-2 py-1.5 rounded-lg">
                          <File className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                          <span className="text-xs text-gray-300 max-w-[120px] truncate">{fileData.name}</span>
                          <button
                            onClick={() => removeFile(idx)}
                            className="w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center flex-shrink-0"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-end space-x-2">
                {/* File upload */}
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.pdf,.doc,.docx,.txt"
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-3 bg-white/10 hover:bg-white/10 border border-white/10 hover:border-cyan-500/40 text-gray-400 hover:text-cyan-400 rounded-xl transition-all flex-shrink-0"
                  title="Đính kèm file"
                >
                  <Paperclip className="w-5 h-5" />
                </button>

                {/* Textarea */}
                <div className="flex-1">
                  <textarea
                    ref={textareaRef}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyPress={handleKeyPress}
                    placeholder="Nhập tin nhắn, URL, email hoặc số điện thoại cần kiểm tra..."
                    rows={1}
                    className="w-full px-4 py-3 bg-white/10 border border-white/10 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all resize-none text-sm"
                    style={{ minHeight: '48px', maxHeight: '120px' }}
                    data-testid="chatbox-input"
                  />
                </div>

                {/* Send */}
                <button
                  onClick={handleSendMessage}
                  disabled={(!inputText.trim() && selectedFiles.length === 0) || isTyping}
                  className="px-5 py-3 bg-gradient-to-r from-cyan-500 to-blue-500 text-white rounded-xl hover:from-cyan-400 hover:to-blue-400 transition-all shadow-lg hover:shadow-cyan-500/30 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2 flex-shrink-0"
                  data-testid="chatbox-send-btn"
                >
                  <Send className="w-5 h-5" />
                  <span className="hidden sm:inline text-sm font-medium">Gửi</span>
                </button>
              </div>

              <p className="text-xs text-gray-500 mt-2 text-center">
                Enter để gửi · Shift+Enter xuống dòng · Kết quả chỉ mang tính tham khảo dựa trên dữ liệu bạn cung cấp, hãy xác minh thêm trước khi chuyển tiền
              </p>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};

export default ChatboxAI;
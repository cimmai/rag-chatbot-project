document.addEventListener('DOMContentLoaded', () => {
    const fileInput = document.getElementById('file-input');
    const fileList = document.getElementById('file-list');
    const uploadForm = document.getElementById('upload-form');
    const processBtn = document.getElementById('process-btn');
    const uploadStatus = document.getElementById('upload-status');
    const chatOverlay = document.getElementById('chat-overlay');
    const questionInput = document.getElementById('question-input');
    const sendBtn = document.getElementById('send-btn');
    const chatForm = document.getElementById('chat-form');
    const chatContainer = document.getElementById('chat-container');

    // Handle file selection
    fileInput.addEventListener('change', () => {
        const files = fileInput.files;
        fileList.innerHTML = '';
        
        if (files.length > 0) {
            processBtn.disabled = false;
            Array.from(files).forEach(file => {
                const fileItem = document.createElement('div');
                fileItem.className = 'flex items-center gap-2 text-gray-700';
                fileItem.innerHTML = `<i class="fa-regular fa-file-pdf text-red-500"></i> <span class="truncate">${file.name}</span>`;
                fileList.appendChild(fileItem);
            });
        } else {
            processBtn.disabled = true;
        }
    });

    // Handle form submission for PDF processing
    uploadForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const files = fileInput.files;
        if (files.length === 0) return;

        const formData = new FormData();
        Array.from(files).forEach(file => formData.append('files', file));

        // Loading state
        processBtn.disabled = true;
        fileInput.disabled = true;
        processBtn.innerHTML = '<div class="loader mr-2"></div> Processing...';
        uploadStatus.textContent = "Extracting text and creating embeddings...";
        uploadStatus.className = "mt-3 text-center text-sm font-medium h-5 text-blue-600";

        try {
            const response = await fetch('/upload', {
                method: 'POST',
                body: formData
            });

            const result = await response.json();

            if (response.ok) {
                uploadStatus.textContent = result.message;
                uploadStatus.className = "mt-3 text-center text-sm font-medium h-5 text-green-600";
                
                // Enable chat UI
                chatOverlay.classList.add('opacity-0');
                setTimeout(() => chatOverlay.classList.add('hidden'), 300);
                
                questionInput.disabled = false;
                sendBtn.disabled = false;
            } else {
                throw new Error(result.detail || 'Failed to process PDFs.');
            }
        } catch (error) {
            uploadStatus.textContent = error.message;
            uploadStatus.className = "mt-3 text-center text-sm font-medium h-5 text-red-600";
        } finally {
            // Restore button state
            processBtn.innerHTML = '<span>Process Documents</span>';
            processBtn.disabled = false;
            fileInput.disabled = false;
        }
    });

    // Handle Chat Question
    chatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const question = questionInput.value.trim();
        if (!question) return;

        // Add user message to UI
        addMessageToChat(question, 'user');
        
        // Clear input and show typing state
        questionInput.value = '';
        questionInput.disabled = true;
        sendBtn.disabled = true;

        const botMsgId = addMessageToChat('', 'bot', true);

        try {
            const response = await fetch('/ask', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ question: question })
            });

            const result = await response.json();

            if (response.ok) {
                updateBotMessage(botMsgId, result.answer);
            } else {
                throw new Error(result.detail || 'An error occurred while answering.');
            }
        } catch (error) {
            updateBotMessage(botMsgId, `Error: ${error.message}`);
        } finally {
            questionInput.disabled = false;
            sendBtn.disabled = false;
            questionInput.focus();
        }
    });

    // Listen to input changes to manage send button state logically
    questionInput.addEventListener('input', () => {
        sendBtn.disabled = questionInput.value.trim().length === 0;
    });

    function addMessageToChat(text, sender, isLoader = false) {
        const msgDiv = document.createElement('div');
        const id = 'msg-' + Date.now();
        msgDiv.id = id;
        
        if (sender === 'user') {
            msgDiv.className = "flex gap-4 p-4 glass rounded-2xl max-w-[85%] ml-auto shadow-sm border border-gray-100 flex-row-reverse bg-blue-50/50";
            msgDiv.innerHTML = `
                <div class="w-10 h-10 rounded-full bg-blue-600 flex items-center justify-center shrink-0">
                    <i class="fa-solid fa-user text-white"></i>
                </div>
                <div class="text-right">
                    <p class="text-sm font-medium text-gray-800 mb-1">You</p>
                    <p class="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">${escapeHTML(text)}</p>
                </div>
            `;
        } else {
            msgDiv.className = "flex gap-4 p-4 glass rounded-2xl max-w-[85%] mr-auto shadow-sm border border-gray-100 bg-white/50";
            
            const contentHTML = isLoader ? 
                `<div class="flex space-x-1 items-center h-5">
                    <div class="w-2 h-2 bg-blue-400 rounded-full animate-bounce"></div>
                    <div class="w-2 h-2 bg-blue-400 rounded-full animate-bounce" style="animation-delay: 0.1s"></div>
                    <div class="w-2 h-2 bg-blue-400 rounded-full animate-bounce" style="animation-delay: 0.2s"></div>
                </div>` : 
                `<p class="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">${formatTextAsHTML(text)}</p>`;
                
            msgDiv.innerHTML = `
                <div class="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center shrink-0">
                    <i class="fa-solid fa-robot text-blue-600"></i>
                </div>
                <div class="w-full">
                    <p class="text-sm font-medium text-gray-800 mb-1">AI Assistant</p>
                    <div class="content-div">${contentHTML}</div>
                </div>
            `;
        }

        chatContainer.appendChild(msgDiv);
        chatContainer.scrollTop = chatContainer.scrollHeight;
        return id;
    }

    function updateBotMessage(id, text) {
        const msgDiv = document.getElementById(id);
        if (msgDiv) {
            const contentDiv = msgDiv.querySelector('.content-div');
            contentDiv.innerHTML = `<p class="text-gray-700 leading-relaxed text-sm whitespace-pre-wrap">${formatTextAsHTML(text)}</p>`;
            chatContainer.scrollTop = chatContainer.scrollHeight;
        }
    }

    function escapeHTML(str) {
        return str.replace(/[&<>'"]/g, 
            tag => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                "'": '&#39;',
                '"': '&quot;'
            }[tag])
        );
    }
    
    // Simple basic text formatting logic (Markdown-ish bolding) for better UX
    function formatTextAsHTML(str) {
        let escaped = escapeHTML(str);
        // Convert **text** to <strong>text</strong>
        escaped = escaped.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        return escaped;
    }
});

// dev.js - 用于popup.html，负责转发iframe与background之间的消息

// 获取iframe元素
const targetIframe = document.getElementById('target-iframe');

// 监听来自iframe的消息
window.addEventListener('message', async (event) => {
    // 验证消息来源（安全措施，仅处理指定域名的消息）
    const allowedOrigins = [
            'http://localhost:5666',
			'http://addon.ainop.live',
			'https://addon.ainop.live',
		];
    if (!allowedOrigins.includes(event.origin)) {
        console.warn('拒绝处理来自未授权域名的消息:', event.origin);
        return;
    }

    const message = event.data;
    if (!message || typeof message !== 'object') {
        console.warn('无效的消息格式:', message);
        return;
    }

    console.log(`[dev.js] 收到iframe消息:`, message);

    try {

        if (message.type === 'setLocalStorage') {
            await chrome.storage.local.set(message.data);
            console.log('[dev.js] setLocalStorage 数据已存储到 chrome.storage.local');
            // 可选：向 iframe 回复存储成功的消息
            targetIframe.contentWindow.postMessage({
                type: 'setLocalStorageResponse',
                response: '数据已存储',
                timestamp: Date.now()
            }, event.origin);
            return;
        }

        // 转发消息到background.js
        const backgroundResponse = await chrome.runtime.sendMessage({
            type: message.type,
            data: message.data,
            timestamp: message.timestamp,
            origin: message.origin
        });

        console.log(`[dev.js] 收到background响应:`, backgroundResponse);
        console.log(`[dev.js] 收到background响应:`, message);

        const responseType = (backgroundResponse && backgroundResponse.type) ?
            `${backgroundResponse.type}Response` :
            `${message.type}Response`;

        // 将background的响应回传给iframe
        targetIframe.contentWindow.postMessage({
            type: responseType, // 回传类型加Response后缀，如getTiktokTabs -> getTiktokTabsResponse
            response: backgroundResponse,
            timestamp: Date.now()
        }, event.origin);

    } catch (error) {
        console.error(`[dev.js] 消息转发失败:`, error);
        // 发送错误信息给iframe
        targetIframe.contentWindow.postMessage({
            type: `${message.type}Error`,
            error: error.message || '消息处理失败',
            timestamp: Date.now()
        }, event.origin);
    }
});

// 在 dev.js 中添加
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    console.log('dev.js 收到消息:', request);

    // 处理特定类型的消息
    if (request.type === 'sendMessage') {
        const data = request.data
        targetIframe.contentWindow.postMessage({
            type: `${request.msg_type}Response`, // 回传类型加Response后缀，如getTiktokTabs -> getTiktokTabsResponse
            response: data,
            timestamp: Date.now()
        }, '*');
        sendResponse({success: true});
        return true;
    }
});

// // 初始化日志显示
// const messageBox = document.getElementById('message-box');
// const messagesContainer = document.getElementById('messages');
// const closeBtn = document.querySelector('.close-btn');

// // 关闭消息框
// closeBtn.addEventListener('click', () => {
//     messageBox.style.display = 'none';
// });

// // 显示通信日志
// function showLog(text, isError = false) {
//     const logItem = document.createElement('div');
//     logItem.style.margin = '4px 0';
//     logItem.style.padding = '4px';
//     logItem.style.borderRadius = '2px';
//     logItem.style.backgroundColor = isError ? '#ffebee' : '#f1f8e9';
//     logItem.style.color = isError ? '#c62828' : '#2e7d32';
//     logItem.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;

//     messagesContainer.appendChild(logItem);
//     messagesContainer.scrollTop = messagesContainer.scrollHeight; // 滚动到底部
//     messageBox.style.display = 'block'; // 显示消息框
// }

// // 初始日志
// showLog('通信转发服务已启动');
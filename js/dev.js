// dev.js - 用于popup.html，负责转发iframe与background之间的消息

// 获取iframe元素
const targetIframe = document.getElementById('target-iframe');

// 监听来自iframe的消息
window.addEventListener('message', async (event) => {
    // 验证消息来源（安全措施，仅处理指定域名的消息）
    // const allowedOrigins = ['http://addon.ainop.live'];
    // if (!allowedOrigins.includes(event.origin)) {
    //     console.warn('拒绝处理来自未授权域名的消息:', event.origin);
    //     return;
    // }

    const message = event.data;
    if (!message || typeof message !== 'object') {
        console.warn('无效的消息格式:', message);
        return;
    }

    console.log(`[dev.js] 收到iframe消息:`, message);

    try {
        // 转发消息到background.js
        const backgroundResponse = await chrome.runtime.sendMessage({
            type: message.type,
            data: message.data,
            timestamp: message.timestamp,
            origin: message.origin
        });

        console.log(`[dev.js] 收到background响应:`, backgroundResponse);

        // 将background的响应回传给iframe
        targetIframe.contentWindow.postMessage({
            type: `${message.type}Response`, // 回传类型加Response后缀，如getTiktokTabs -> getTiktokTabsResponse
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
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

document.addEventListener('DOMContentLoaded', async () => {
    console.log('dev.js DOMContentLoaded');
    try {
        const response = await chrome.runtime.sendMessage({ type: "stopGlobalTask" });
        console.log("检查任务状态成功:", response);
    } catch (error) {
        console.error("检查任务状态失败:", error);
    }
});
// 新增状态跟踪变量
let messageSendState = {
    successCount: 0,       // 成功发送计数
    currentPage: 0,        // 当前查询页码
    needSendNum: 0,        // 需要发送的总人数
    isProcessing: false    // 是否正在处理中，防止并发问题
};

// 重置发送状态
function resetSendState() {
    messageSendState = {
        successCount: 0,
        currentPage: 0,
        needSendNum: 0,
        isProcessing: false
    };
}

// 从存储中获取最新的searchData
async function getStoredSearchData() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['creatorSearchData'], (result) => {
            // 如果没有存储数据，返回默认初始值
            const defaultData = {
                "algorithm": 1,
                "filter_params": {},
                "pagination": {"page": 0, "size": 12},
                "query": ""
            };
            resolve(result.creatorSearchData || defaultData);
        });
    });
}

// 更新存储中的searchData
async function updateSearchData(newSearchData) {
    return new Promise((resolve, reject) => {
        if (!newSearchData || typeof newSearchData !== 'object') {
            reject(new Error('无效的searchData格式'));
            return;
        }
        chrome.storage.local.set({creatorSearchData: newSearchData}, () => {
            if (chrome.runtime.lastError) {
                reject(chrome.runtime.lastError);
            } else {
                resolve();
            }
        });
    });
}

async function executeScriptInTab(tabId, scriptParams) {
    try {
        console.log("执行脚本参数-params:", scriptParams);

        // 确保参数可序列化
        const serializableParams = JSON.parse(JSON.stringify(scriptParams));

        // 注入代码到目标标签页
        const results = await chrome.scripting.executeScript({
            target: {tabId: tabId},
            world: "MAIN",
            func: (params, tabId) => {
                // 这里的代码将在目标页面上下文中执行
                const scriptElement = document.createElement("script");
                scriptElement.setAttribute("block--1", "");
                scriptElement.classList.add("jtl-custom-js");
                scriptElement.textContent = `(function() {
                    // 注入脚本参数
                    const scriptParams = ${JSON.stringify(params)};
                    console.log('脚本参数:', scriptParams);
                 
                    // 等待页面加载完成后执行发送消息操作
                    setTimeout(async () => {
                        try {
                            const result = await window.sendMessageToCreator(scriptParams);
                            console.log("消息发送结果:", result);
                            // 使用 postMessage 与 content script 通信
                            window.postMessage({
                                type: 'MESSAGE_SEND_RESULT',
                                data: { 
                                    success: result, 
                                    timestamp: Date.now(),
                                    tabId: ${tabId}
                                }
                            }, '*');
                        } catch (error) {
                            console.error("发送消息时出错:", error);
                            // 错误情况也通过 postMessage 发送
                            window.postMessage({
                                type: 'MESSAGE_SEND_RESULT',
                                data: { 
                                    success: false, 
                                    error: error.message,
                                    timestamp: Date.now(),
                                    tabId: ${tabId}
                                }
                            }, '*');
                        }
                    }, 2000);
                })();
                `;
                document.head.appendChild(scriptElement);
            },
            args: [serializableParams, tabId]
        });
        console.log(`成功向标签页 ${tabId} 注入代码`);
        return results;
    } catch (error) {
        console.error(`向标签页 ${tabId} 注入代码失败:`, error);
        throw error;
    }
}

// 检查消息发送结果
async function checkMessageSendResult() {
    try {
        return new Promise((resolve) => {
            chrome.storage.local.get(['messageSendResult'], (result) => {
                resolve(result.messageSendResult);
            });
        });
    } catch (error) {
        console.error(`检查消息发送结果失败:`, error);
        return null;
    }
}

// 处理达人列表的发送逻辑
async function processCreatorList(creatorList, accountInfo, sendMessageParams) {
    // 遍历当前页的达人列表
    for (let i = 0; i < creatorList.length; i++) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        // 检查是否已达到目标发送数量
        if (messageSendState.successCount >= messageSendState.needSendNum) {
            console.log(`已完成目标发送数量: ${messageSendState.needSendNum}，停止发送`);
            resetSendState();
            return {success: true, message: `已完成目标发送数量: ${messageSendState.successCount}`};
        }

        const creator = creatorList[i];
        // 验证当前达人数据
        if (!creator || !creator.creator_oecuid) {
            console.warn(`第${i}个达人数据不完整，跳过处理`);
            continue;
        }

        sendToPopup('sendMessage', '开始处理达人列表', {
            nick_name: creator.handle.value
        });

        // 构造URL并打开新窗口
        const tabUrl = `https://affiliate.tiktokshopglobalselling.com/seller/im?shop_id=` +
            accountInfo.binding_seller_id +
            `&creator_id=` + creator.creator_oecuid.value;
        console.log(`打开新窗口，处理达人: ${creator.creator_oecuid.value}，URL: ${tabUrl}`);

        // 打开新标签页
        try {
            await new Promise((resolve, reject) => {
                chrome.tabs.create({url: tabUrl}, async (newTab) => {
                    if (chrome.runtime.lastError) {
                        return reject(chrome.runtime.lastError);
                    }

                    // 等待页面加载完成
                    await new Promise(resolve => setTimeout(resolve, 3000));

                    try {
                        // 注入代码到目标标签页
                        await executeScriptInTab(newTab.id, sendMessageParams.message_type);

                        // 轮询检查消息发送结果
                        let result = null;
                        let attempts = 0;
                        const maxAttempts = 60;

                        while (attempts < maxAttempts && !result) {
                            await new Promise(resolve => setTimeout(resolve, 1000));
                            console.log(`正在检查消息发送结果，尝试次数: ${attempts}`);
                            result = await checkMessageSendResult();
                            attempts++;
                        }

                        // 处理结果
                        if (result) {
                            console.log(`达人${creator.creator_oecuid.value}消息发送结果:`, result);
                            if (result.success) {
                                messageSendState.successCount++;
                                console.log(`发送成功，当前计数: ${messageSendState.successCount}/${messageSendState.needSendNum}`);
                            }
                            sendToPopup('sendMessage', '开始处理达人列表', {
                                nick_name: creator.handle.value,
                                status: result.success,
                            });
                        } else {
                            console.log(`达人${creator.creator_oecuid.value}超时未获取到发送结果`);
                            sendToPopup('sendMessage', '开始处理达人列表', {
                                nick_name: creator.handle.value,
                                status: false,
                            });
                        }
                        //清理 messageSendResult
                        chrome.storage.local.remove('messageSendResult');
                        // 关闭标签页
                        chrome.tabs.remove(newTab.id);
                        resolve();
                    } catch (error) {
                        console.error(`处理达人${creator.creator_oecuid.value}时出错:`, error);
                        sendToPopup('sendMessage', '开始处理达人列表', {
                            nick_name: creator.handle.value,
                            status: false,
                        });
                        chrome.tabs.remove(newTab.id);
                        resolve(); // 即使出错也继续处理下一个
                    }
                });
            });
        } catch (error) {
            console.error(`打开标签页失败:`, error);
        }
    }

    // 当前页处理完成，检查是否需要继续加载下一页
    return messageSendState.successCount < messageSendState.needSendNum;
}

// 获取下一页达人列表并继续发送
async function fetchNextPageAndSend(accountInfo, sendMessageParams) {
    // 检查是否已达到目标
    if (messageSendState.successCount >= messageSendState.needSendNum) {
        console.log(`已完成所有发送任务`);
        resetSendState();
        return {success: true, message: '已完成所有发送任务'}
    }

    try {
        // 获取当前标签页
        const tabs = await new Promise(resolve => {
            chrome.tabs.query({url: ["*://*.tiktokshopglobalselling.com/*"]}, resolve);
        });

        if (tabs.length === 0) {
            console.warn('未找到目标页面，无法继续获取达人列表');
            resetSendState();
            return {success: false, message: '未找到目标页面，无法继续获取达人列表'}
        }
        const tab = tabs[0];

        // 获取存储的搜索条件并更新页码
        const storedSearch = await getStoredSearchData();
        const nextPageSearch = {
            ...storedSearch,
            pagination: {
                ...storedSearch.pagination,
                page: messageSendState.currentPage
            }
        };

        console.log(`获取第${messageSendState.currentPage}页达人列表，条件:`, nextPageSearch);

        // 请求下一页达人列表
        const creatorListResponse = await new Promise(resolve => {
            chrome.tabs.sendMessage(tab.id, {
                ...nextPageSearch,
                type: "getCreatorList"
            }, resolve);
        });

        if (!creatorListResponse || !creatorListResponse.success ||
            creatorListResponse.data.code !== 0 ||
            !creatorListResponse.data.creator_profile_list ||
            creatorListResponse.data.creator_profile_list.length === 0) {
            console.log(`第${messageSendState.currentPage}页无达人数据，停止发送`);
            resetSendState();
            return;
        }

        // 保存当前页码的搜索条件
        await updateSearchData(nextPageSearch);

        sendToPopup('sendMessage', '开始处理达人列表', {
            total: creatorListResponse.data.creator_profile_list.length,
            needSendNum: messageSendState.needSendNum
        });

        // 处理当前页达人列表
        const needContinue = await processCreatorList(
            creatorListResponse.data.creator_profile_list,
            accountInfo,
            sendMessageParams
        );

        // 如果需要继续，页码+1并获取下一页
        if (needContinue) {
            messageSendState.currentPage++;
            await fetchNextPageAndSend(accountInfo, sendMessageParams);
        }
    } catch (error) {
        console.error(`获取下一页达人列表失败:`, error);
        resetSendState();
    }
}

// 开始发送消息
async function sendMessage(request) {
    console.log("开始发送消息:", request)

    // 防止重复处理
    if (messageSendState.isProcessing) {
        console.warn("已有发送任务正在进行中，忽略新请求");
        return {success: false, error: '已有发送任务正在进行中，忽略新请求'};
    }

    // 数据验证
    if (!request || !request.send_message) {
        console.error("请求数据不完整，缺少send_message");
        return {success: false, error: '请求数据不完整，缺少send_message'};
    }

    // 初始化发送状态
    resetSendState();
    messageSendState.needSendNum = request.send_message.need_send_num || 0;
    messageSendState.isProcessing = true;

    if (messageSendState.needSendNum <= 0) {
        console.error("need_send_num必须大于0");
        resetSendState();
        return {success: false, error: '发送数量不能为0'};
    }

    try {
        // 获取店铺信息
        const tabs = await new Promise(resolve => {
            chrome.tabs.query({url: ["*://*.tiktokshopglobalselling.com/*"]}, resolve);
        });

        if (tabs.length === 0) {
            console.warn('未找到目标页面，无法获取店铺信息');
            resetSendState();
            return {success: false, error: '未找到目标页面，无法获取店铺信息'};
        }
        const tab = tabs[0];

        // 获取店铺信息
        const accountInfo = await new Promise(resolve => {
            chrome.tabs.sendMessage(tab.id, {type: "getAccountInfo"}, (response) => {
                if (response && response.success && response.data.code === 0) {
                    resolve(response.data);
                } else {
                    resolve(null);
                }
            });
        });

        if (!accountInfo) {
            console.error("获取店铺信息失败");
            resetSendState();
            return {success: false, error: '获取店铺信息失败'};
        }

        // 从存储获取初始页码
        const storedSearch = await getStoredSearchData();
        messageSendState.currentPage = storedSearch.pagination?.page || 0;

        // 开始获取第一页并发送
        return fetchNextPageAndSend(accountInfo, request.send_message);
    } catch (error) {
        console.error("发送消息初始化失败:", error);
        resetSendState();
        return {success: false, error: '发送消息初始化失败'};
    }

}

async function getProductList(request) {
    console.log("开始获取商品列表:", request)

    try {
        // 获取店铺信息
        const tabs = await new Promise(resolve => {
            chrome.tabs.query({url: ["*://*.tiktokshopglobalselling.com/*"]}, resolve);
        });

        if (tabs.length === 0) {
            console.warn('未找到目标页面，无法获取店铺信息');
            resetSendState();
            return {success: false, error: '未找到目标页面，无法获取店铺信息'};
        }
        const tab = tabs[0];

        // 获取店铺信息
        const accountInfo = await new Promise(resolve => {
            chrome.tabs.sendMessage(tab.id, {type: "getAccountInfo"}, (response) => {
                if (response && response.success && response.data.code === 0) {
                    resolve(response.data);
                } else {
                    resolve(null);
                }
            });
        });

        if (!accountInfo) {
            console.error("获取店铺信息失败");
            resetSendState();
            return {success: false, error: '获取店铺信息失败'};
        }

        console.log("获取店铺信息成功:", accountInfo)

        const productList = await new Promise(resolve => {
            const requestData = {
                ...request,
                oec_seller_id: accountInfo.binding_seller_id
            };
            chrome.tabs.sendMessage(tab.id, requestData, (response) => {
                if (response && response.success && response.data.code === 0) {
                    resolve(response.data);
                } else {
                    resolve(null);
                }
            });
        });
        if (productList) {
            return {success: true, data: productList}; // 返回成功结果
        } else {
            return {success: false, error: '获取商品列表数据失败'};
        }

    } catch (error) {
        console.error("获取商品列表失败:", error);
        return {success: false, error: error.message}; // 返回错误信息
    }
}

// 获取店铺信息
async function getAccountInfo() {
    try {
        // 获取店铺信息
        const tabs = await new Promise(resolve => {
            chrome.tabs.query({url: ["*://*.tiktokshopglobalselling.com/*"]}, resolve);
        });

        if (tabs.length === 0) {
            console.warn('未找到目标页面，无法获取店铺信息');
            resetSendState();
            return {success: false, error: '未找到目标页面，无法获取店铺信息'};
        }
        const tab = tabs[0];

        // 获取店铺信息
        const accountInfo = await new Promise(resolve => {
            chrome.tabs.sendMessage(tab.id, {type: "getAccountInfo"}, (response) => {
                if (response && response.success && response.data.code === 0) {
                    resolve(response.data);
                } else {
                    resolve(null);
                }
            });
        });

        if (!accountInfo) {
            console.error("获取店铺信息失败");
            resetSendState();
            return {success: false, error: '获取店铺信息失败'};
        }
        return {success: true, data: accountInfo};

    } catch (e) {
        console.error("获取店铺信息失败:", e);
        return {success: false, error: e.message};
    }
}

//获取推荐达人列表
async function getRecommendedCreators(tabId, oecSellerId) {
    try {
        return await new Promise((resolve, reject) => {
            chrome.tabs.sendMessage(tabId, {type: "getRecommendedCreators", oec_seller_id: oecSellerId}, (response) => {
                if (chrome.runtime.lastError) {
                    reject(chrome.runtime.lastError);
                } else if (response && response.success) {
                    resolve(response.data);
                } else {
                    reject(new Error("获取推荐达人失败"));
                }
            });
        });
    } catch (error) {
        console.error("获取推荐达人列表失败:", error);
        throw error;
    }
}

//创建邀约分组
async function createInvitationGroup(tabId, data, oecSellerId) {
    try {
        return await new Promise((resolve, reject) => {
            chrome.tabs.sendMessage(tabId, {
                data: data,
                type: "createInvitationGroup",
                oec_seller_id: oecSellerId
            }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(chrome.runtime.lastError);
                } else if (response && response.success) {
                    resolve(response.data);
                } else {
                    reject(new Error("创建分组失败"));
                }
            });
        });
    } catch (error) {
        console.error("创建分组失败:", error);
        throw error;
    }
}

// 获取分组id
async function getInvitationGroupId(tabId, invitationGroupData, oecSellerId) {
    try {
        // 第一步：获取推荐达人
        console.log("开始执行第一步：获取推荐达人");
        const recommendedCreators = await getRecommendedCreators(tabId, oecSellerId);
        if (!recommendedCreators || recommendedCreators.code !== 0 || recommendedCreators.creator_profile_list.length === 0) {
            throw new Error("未获取到推荐达人列表");
        }
        console.log("获取推荐达人成功，共获取到", recommendedCreators.creator_profile_list.length, "位达人");

        // 第二步：创建邀约分组
        let groupCreationResult = null;
        let retryCount = 0;
        const maxRetries = 3;
        const creatorList = recommendedCreators.creator_profile_list;

        // 尝试创建分组，如果失败则更换达人重试
        while (!groupCreationResult && retryCount < maxRetries && retryCount < creatorList.length) {
            try {
                // 从推荐达人中选择一个作为初始达人
                const initialCreator = creatorList[retryCount];
                const initialCreatorId = initialCreator.creator_oecuid.value;
                const groupName = "group_" + new Date().getTime(); // 使用时间戳确保唯一性

                // 更新邀请数据中的初始达人信息
                const updatedInvitationData = {
                    invitation_group: {
                        ...invitationGroupData.invitation_group,
                        name: groupName,
                        creator_id_list: [
                            {
                                base_info: {
                                    creator_id: "",
                                    nick_name: "",
                                    creator_oec_id: initialCreatorId
                                }
                            }
                        ]
                    }
                };

                console.log(`尝试使用达人 ${initialCreator.handle.value} / id: ${initialCreatorId} 创建分组`);
                groupCreationResult = await createInvitationGroup(tabId, updatedInvitationData, oecSellerId);
                console.log("分组创建成功:", groupCreationResult);

            } catch (error) {
                console.warn(`第${retryCount + 1}次创建分组失败:`, error.message);
                retryCount++;
            }
        }


    } catch (error) {
        console.error("获取分组id失败:", error);
        throw error;
    }
}


async function targetInvitation(request) {
    console.log("开始邀约:", request)

    try {
        // 获取店铺信息
        const tabs = await new Promise(resolve => {
            chrome.tabs.query({url: ["*://*.tiktokshopglobalselling.com/*"]}, resolve);
        });

        if (tabs.length === 0) {
            console.warn('未找到目标页面，无法获取店铺信息');
            resetSendState();
            return {success: false, error: '未找到目标页面，无法获取店铺信息'};
        }
        const tab = tabs[0];

        // 获取店铺信息
        const accountInfo = await new Promise(resolve => {
            chrome.tabs.sendMessage(tab.id, {type: "getAccountInfo"}, (response) => {
                if (response && response.success && response.data.code === 0) {
                    resolve(response.data);
                } else {
                    resolve(null);
                }
            });
        });

        if (!accountInfo) {
            console.error("获取店铺信息失败");
            resetSendState();
            return {success: false, error: '获取店铺信息失败'};
        }

        console.log("获取店铺信息成功:", accountInfo)
        const oecSellerId = accountInfo.binding_seller_id

        await getInvitationGroupId(tab.id, request.data, oecSellerId)


    } catch (error) {
        console.error("邀约失败:", error);
        return {success: false, error: error.message};
    }
}

// background.js (扩展现有onMessage监听器)
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    console.log('background.js收到消息：', request);

    switch (request.type) {
        case "getAccountInfo":
            getAccountInfo().then(r => sendResponse(r))
            return true;

        // 自动私信
        case "sendMessage":
            console.log("background.js → switch:SendMessage start")
            sendMessage(request.data).then(r => sendResponse(r))
            return true;

        case "messageSendResult":
            // 由background执行存储操作（有完整权限）
            chrome.storage.local.set({messageSendResult: request.data}, () => {
                if (chrome.runtime.lastError) {
                    console.error("存储messageSendResult失败:", chrome.runtime.lastError);
                    sendResponse({success: false});
                } else {
                    sendResponse({success: true});
                }
            });
            return true; // 表示需要异步发送响应

        case "getProductList":
            console.log("获取产品列表")
            getProductList(request).then(result => {
                sendResponse(result);
            });
            return true;

        case "targetInvitation"://邀约
            console.log("background.js → switch:targetInvitation start")
            targetInvitation(request).then(result => {
                sendResponse(result);
            });
            return true;

        default:
            console.warn('未知的消息类型：', request.type);
            sendResponse({status: 'error', message: '未知的消息类型'});
            break;

    }
});

function sendToPopup(type, status, details = {}) {
    // 获取所有popup页面
    chrome.runtime.sendMessage({
        type: type,
        status: status,
        details: details,
        timestamp: Date.now()
    }, (response) => {
        if (chrome.runtime.lastError) {
            // 忽略popup未打开的错误
            console.log('popup可能未打开，状态消息发送失败');
        }
    });
}

// 监听扩展图标点击事件，在新窗口中打开popup.html
chrome.action.onClicked.addListener((tab) => {
    // 在新窗口中打开popup.html
    // 注意：在service worker中不能使用screen对象，所以不指定left和top
    // Chrome会默认在屏幕居中位置打开窗口
    chrome.storage.local.remove('creatorSearchData');
    chrome.storage.local.remove('messageSendResult');
    chrome.windows.create({
        url: 'popup.html', type: 'popup', width: 1200,  // 稍微大一点以容纳窗口边框
        height: 650 // 稍微大一点以容纳窗口边框
    }, (window) => {
        console.log('新窗口已创建:', window.id);
    });
});
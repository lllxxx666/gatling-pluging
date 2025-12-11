async function getTabsByDomains(platform) {
    let domains = [];

    // 根据平台类型确定要查询的域名
    if (platform === 0) {
        // 商家平台
        domains = ["*://*.tiktokshopglobalselling.com/*", "*://*.tiktok.com/*"];
    } else if (platform === 1) {
        // 机构平台
        domains = ["*://*.tiktokshop.com/*"];
    }

    return await new Promise(resolve => {
        chrome.tabs.query({url: domains}, resolve);
    });
}

async function getAccountConfig() {
    try {
        const result = await chrome.storage.local.get(['accessToken', 'platform', 'accessCodes']);
        return {
            platform: result.platform,
            accessToken: result.accessToken,
            accessCodes: result.accessCodes
        };
    } catch (error) {
        console.error("读取配置失败:", error);
        return null;
    }
}

async function getActiveTab() {
    const platform = (await getAccountConfig()).platform;
    const tabs = await getTabsByDomains(platform);
    if (tabs.length === 0) {
        return null;
    }
    return tabs[0];
}

// 新增状态跟踪变量
let globalTaskState = {
    successCount: 0,       // 成功发送计数
    currentPage: 0,        // 当前查询页码
    needSendNum: 0,        // 需要发送的总人数
    isProcessing: false,    // 是否正在处理中，防止并发问题
    isPrefetching: false,   // 是否正在预取中，防止并发问题
    tabId: null,
    sendTabId: null,
    taskName: null,
};

// 更新任务状态的函数
function updateGlobalTaskState(state) {
    globalTaskState = {...globalTaskState, ...state};
    // 持久化到 storage
    chrome.storage.local.set({globalTaskState});
}

// 获取任务状态的函数
function getGlobalTaskState() {
    return new Promise((resolve) => {
        chrome.storage.local.get(['globalTaskState'], (result) => {
            resolve(result.globalTaskState);
        });
    });
}

// 重置发送状态
function resetGlobalTaskState() {
    globalTaskState = {
        successCount: 0,
        currentPage: 0,
        needSendNum: 0,
        isProcessing: false,
        stopRequested: false,
        isPrefetching: false,
        tabId: null,
        sendTabId: null,
        taskName: null,
    };
    chrome.storage.local.remove('creatorSearchData');
    chrome.storage.local.remove('globalTaskState');
}

async function stopGlobalTask() {
    const localGlobalTaskState = await getGlobalTaskState();
    if (localGlobalTaskState && localGlobalTaskState.tabId) {
        await removeTaskOverlay(localGlobalTaskState.tabId);
    }
    if (localGlobalTaskState && localGlobalTaskState.sendTabId) {
        chrome.tabs.remove(localGlobalTaskState.sendTabId);
    }
    let returnType;
    if (localGlobalTaskState && localGlobalTaskState.taskName) {
        returnType = localGlobalTaskState.taskName
    }
    updateGlobalTaskState({
        isProcessing: false,    // 是否正在处理中，防止并发问题
        tabId: null,
        sendTabId: null,
        taskName: null,
    });
    return {
        success: true,
        type: returnType,
        data: {msg_type: 'info', time: getFormattedDate(), text: `任务已停止`, work_status: false}
    };
}

// 从存储中获取最新的searchData
async function getStoredSearchData(searchData) {
    return new Promise((resolve) => {
        chrome.storage.local.get(['creatorSearchData'], (result) => {
            if (result.creatorSearchData) {
                // 如果存在存储的数据，直接返回
                resolve(result.creatorSearchData);
            } else if (searchData) {
                // 如果不存在存储的数据但提供了默认数据，则保存并返回
                searchData = {
                    ...searchData,
                    pagination: {page: 0, size: 12}
                };
                chrome.storage.local.set({creatorSearchData: searchData}, () => {
                    resolve(searchData);
                });
            } else {
                // 如果都没有，返回null
                resolve(null);
            }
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

async function executeScriptInTab(tabId, creatorName, scriptParams) {
    return new Promise(async (resolve, reject) => {
        try {
            console.log("执行脚本参数-params:", scriptParams);

            // 设置超时机制
            const timeout = setTimeout(() => {
                chrome.runtime.onMessage.removeListener(listener);
                sendToPopup("sendMessage", `达人私信页面加载超时，请检查网络环境`, false);
                reject(new Error('页面加载超时'));
            }, 300000);

            // 监听来自页面的结果
            const listener = (request, sender, sendResponse) => {
                if (request.type === "messageSendResult" && sender.tab && sender.tab.id === tabId) {
                    const data = request.data.data;
                    sendToPopup("sendMessage", data.text, data.work_status);
                    if (!data.success) {
                        clearTimeout(timeout);
                        chrome.runtime.onMessage.removeListener(listener);
                        let success = false
                        if (data.work_status) {
                            success = true
                        }
                        resolve({success: success, work_status: data.work_status, text: data.text});
                    }
                }
            };

            chrome.runtime.onMessage.addListener(listener);

            // 确保参数可序列化
            const serializableParams = JSON.parse(JSON.stringify(scriptParams));

            // 注入代码到目标标签页
            const results = await chrome.scripting.executeScript({
                target: {tabId: tabId},
                world: "MAIN",
                func: (params, tabId, creatorName) => {
                    // 这里的代码将在目标页面上下文中执行
                    const scriptElement = document.createElement("script");
                    scriptElement.setAttribute("block--1", "");
                    scriptElement.classList.add("jtl-custom-js");
                    scriptElement.textContent = `(function() {
                        // 注入脚本参数
                        const scriptParams = ${JSON.stringify(params)};
                        console.log('脚本参数:', scriptParams);
                     
                        function waitForElements() {
                            return new Promise((resolve, reject) => {
                                let attempts = 0;
                                const maxAttempts = 60; // 30秒超时 (60 * 500ms)
                        
                                function check() {
                                    const listItems = document.querySelectorAll('[role=listitem]');
                                    if (listItems.length > 0) {
                                        console.log("私信页面加载成功:", listItems.length);
                                        resolve(true);
                                    } else if (attempts >= maxAttempts) {
                                        console.log("私信页面加载失败:", attempts);
                                        reject(new Error('私信页面加载失败 请检查网络环境'));
                                    } else {
                                        attempts++;
                                        setTimeout(check, 500);
                                    }
                                }
                        
                                check();
                            });
                        }
                     
                        waitForElements().then(async () => {
                            
                            try {
                                console.log("加载成功:开始发送私信");
                                const result = await window.sendMessageToCreator(${tabId},${JSON.stringify(creatorName)},scriptParams);
                                console.log("消息发送结果:", result);
                                // 使用 postMessage 与 content script 通信
                                window.postMessage({
                                    type: 'MESSAGE_SEND_RESULT',
                                    data: { 
                                        data: result, 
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
                                        data: false, 
                                        error: error.message,
                                        timestamp: Date.now(),
                                        tabId: ${tabId}
                                    }
                                }, '*');
                            }
                        }).catch(error => {
                            console.error("页面加载失败:", error);
                            // 发送加载失败消息给background
                            window.postMessage({
                                type: 'MESSAGE_SEND_RESULT',
                                data: { 
                                    data: false, 
                                    error: error.message,
                                    timestamp: Date.now(),
                                    tabId: ${tabId}
                                }
                            }, '*');
                        });
                    })();`;
                    document.head.appendChild(scriptElement);
                },
                args: [serializableParams, tabId, creatorName]
            });
            console.log(`成功向标签页 ${tabId} 注入代码`);
        } catch (error) {
            console.error(`向标签页 ${tabId} 注入代码失败:`, error);
            reject(error);
        }
    });
}

// 开始发送消息
async function sendMessage(request) {
    console.log("开始发送消息:", request)
    // 数据验证
    if (!request || !request.send_message) {
        console.error("请求数据不完整，缺少send_message");
        return {
            success: false,
            msg_type: 'result',
            error: '请求数据不完整，缺少send_message',
            message: '请求数据不完整，请填写必填项'
        };
    }

    const isBenchmarkShop = request.send_message.is_benchmark_shop || false;//对标店铺
    globalTaskState.needSendNum = request.send_message.need_send_num || 0;
    if (!isBenchmarkShop && globalTaskState.needSendNum <= 0) {
        console.error("need_send_num必须大于0");
        resetGlobalTaskState();
        return {success: false, msg_type: 'result', error: '发送数量不能为0', message: '请输入发需送达人数量'};
    }

    try {
        // 获取 tab
        const tab = await getActiveTab();
        if (!tab) {
            console.warn('请在游览器中打开tiktok页面并登录您需要操作的账号');
            resetGlobalTaskState();
            return {success: false, error: '请在游览器中打开tiktok页面并登录您需要操作的账号'};
        }

        updateGlobalTaskState({
            isProcessing: true,    // 是否正在处理中，防止并发问题
            tabId: tab.id,
            taskName: 'sendMessage',
        })

        // 获取账户信息
        const accountResult = await getAccountInfo();
        if (!accountResult.success) {
            console.error("获取店铺信息失败");
            resetGlobalTaskState();
            return {success: false, error: accountResult.error};
        }
        const accountInfo = accountResult.data;
        const oecSellerId = accountInfo.binding_seller_id ||
            accountInfo?.partner_biz_role_info?.market_list?.[0]?.type_list?.[0]?.partner_id ||
            null;
        if (!oecSellerId) {
            console.error("无法获取有效的店铺ID");
            resetGlobalTaskState();
            return {success: false, error: "无法获取有效的店铺ID"};
        }

        let creatorList = [] //达人列表
        let nextCreatorBatch = []//预获取达人
        let benchmarkCreatorPageNo = 1 //店铺推广达人分页
        let benchmarkShopMaxNum = isBenchmarkShop ? request.send_message.message_type.length : 0;//需要查询的最大店铺数量
        let benchmarkShop = 0//店铺下标
        let benchmarkShopId;//对标店铺id
        let minGMV;

        await injectTaskOverlay(tab.id, "stopSendMessage")

        while (isBenchmarkShop || globalTaskState.successCount < globalTaskState.needSendNum) {
            // 检查是否请求停止
            const localGlobalTaskState = await getGlobalTaskState();
            if (!localGlobalTaskState.isProcessing) {
                console.log("收到停止请求，终止私信任务");
                const successCount = globalTaskState.successCount
                resetGlobalTaskState();
                await removeTaskOverlay(tab.id)
                return {
                    success: true,
                    data: {
                        work_status: false,
                        msg_type: 'info',
                        time: getFormattedDate(),
                        text: `任务已手动停止，已完成 ${successCount} 个私信`
                    }
                };
            }

            if (creatorList.length === 0) {
                sendToPopup("sendMessage", `开始获取达人，请稍等`, true)

                if (nextCreatorBatch.length > 0) {
                    creatorList = nextCreatorBatch
                    nextCreatorBatch = []
                    console.log(`使用预获取的达人批次，剩余数量: ${creatorList.length}`);
                    globalTaskState.isPrefetching = false;
                } else {
                    if (isBenchmarkShop && benchmarkShop < benchmarkShopMaxNum) {
                        globalTaskState.isPrefetching = false;
                        const message = request.send_message.message_type[benchmarkShop]
                        const shopName = message.shopName
                        minGMV = message.minGMV
                        sendToPopup("sendMessage", `开始获取对标店铺${shopName}的ID，请稍等`, true)
                        benchmarkShopId = await getBenchmarkShopId(shopName)
                        if (!benchmarkShopId) {
                            sendToPopup("sendMessage", `未找到店铺[${shopName}]的ID，跳过该店铺`, true)
                            benchmarkShop++
                            continue
                        }
                        sendToPopup("sendMessage", `获取对标店铺${shopName}的ID成功`, true)
                        sendToPopup("sendMessage", `开始获取对标店铺${shopName}推广金额在${minGMV}以上的达人，请稍等`, true)

                        try {
                            const result = await getBenchmarkShopCreatorList(tab.id, oecSellerId, benchmarkShopId, minGMV, benchmarkCreatorPageNo, 50)
                            if (result.allCreators.length === 0) {
                                sendToPopup("sendMessage", `获取店铺[${shopName}]达人列表数量为0，跳过该店铺`, true)
                                benchmarkShop++
                                continue
                            }
                            creatorList = result.allCreators
                            benchmarkCreatorPageNo = result.pageNo
                            console.log(`获取对标达人数量：`, creatorList.length)
                            console.log(`获取的达人信息：`, creatorList)
                        } catch (error) {
                            console.error("获取对标店铺达人列表失败:", error)
                            sendToPopup("sendMessage", `获取店铺[${shopName}]达人列表失败，跳过该店铺`, true)
                            // 可以选择跳过该店铺或终止任务
                            benchmarkShop++
                            continue
                        }

                    } else if (!isBenchmarkShop) {
                        //非对标店铺
                        const storedSearch = await getStoredSearchData(request.search_creator);
                        globalTaskState.currentPage = storedSearch.pagination?.page || 0;

                        // 计算需要获取的达人数量：固定9页(108个)或need_send_num，取较小值
                        const needCount = Math.min(108, globalTaskState.needSendNum);
                        creatorList = await getCreatorList(tab.id, oecSellerId, needCount, "sendMessage")
                        console.log(`需要获取的达人信息：`, creatorList)
                        if (creatorList.success) {
                            await removeTaskOverlay(tab.id)
                            return creatorList
                        }
                    }
                }

                sendToPopup("sendMessage", `获取到${creatorList.length}个达人`, true)
                sendToPopup("sendMessage", `开始去除私信过的达人`, true)

                //通过api过滤重复达人
                creatorList = await filterCreators(creatorList, oecSellerId, request, "cooling_filter")
                sendToPopup("sendMessage", `去重后剩余${creatorList.length}个达人`, true)
            }

            // 从达人列表中取出一个达人进行邀请
            const creator = creatorList.shift(); // 取出第一个达人
            const creatorId = creator.creator_oecuid.value;
            sendToPopup("sendMessage", `开始私信达人${creator.handle.value}`, true)

            if (!globalTaskState.isPrefetching) {
                if (isBenchmarkShop) {
                    getBenchmarkShopCreatorList(tab.id, oecSellerId, benchmarkShopId, minGMV, benchmarkCreatorPageNo, 50).then(result => {
                        if (result.allCreators.length === 0) {
                            benchmarkShop++
                            benchmarkCreatorPageNo = 1
                        }
                        nextCreatorBatch = result.allCreators;
                    })
                } else if (!isBenchmarkShop) {
                    const needCount = Math.min(108, globalTaskState.needSendNum);
                    prefetchNextCreatorBatch(tab.id, oecSellerId, needCount, "sendMessage").then(result => {
                        nextCreatorBatch = result;
                    });
                }
            }

            const currentUrl = new URL(tab.url).origin;
            let tabUrl;
            console.log(`当前页面URL: ${currentUrl}`)
            switch (currentUrl) {
                case "https://affiliate.tiktokshopglobalselling.com":
                    tabUrl = currentUrl + "/seller/im?shop_id=" + oecSellerId + "&creator_id=" + creatorId;
                    break;
                case "https://partner.us.tiktokshop.com":
                    tabUrl = currentUrl + "/partner/im?shop_id=" + oecSellerId + "&creator_id=" + creatorId + "&market=100&enter_from=find_creators";
                    break;
            }

            console.log(`打开新窗口，处理达人: ${creatorId}，URL: ${tabUrl}`);

            // 打开新标签页
            try {
                // 在创建标签页之前检查任务状态
                const localGlobalTaskState = await getGlobalTaskState();
                if (!localGlobalTaskState.isProcessing) {
                    console.log("任务已停止，取消打开新标签页");
                    return; // 直接返回，不继续执行
                }

                await new Promise((resolve, reject) => {
                    chrome.tabs.create({url: tabUrl}, async (newTab) => {
                        if (chrome.runtime.lastError) {
                            return reject(chrome.runtime.lastError);
                        }

                        updateGlobalTaskState({
                            sendTabId: newTab.id
                        })

                        try {

                            sendToPopup("sendMessage", `正在加载达人${creator.handle.value}的私信页面...`, true);

                            // 注入代码到目标标签页
                            const result = await executeScriptInTab(newTab.id, creator.handle.value, request.send_message.message_type);
                            if (result) {
                                console.log(`达人${creatorId}消息发送结果:`, result);
                                if (result.success) {
                                    globalTaskState.successCount++;
                                    console.log(`发送成功，当前计数: ${globalTaskState.successCount}/${globalTaskState.needSendNum}`);

                                    const data = {
                                        "creator_id": creatorId,
                                        "shop_id": oecSellerId,
                                        "type": 1,
                                        "nick_name": creator.handle.value
                                    };

                                    //保存私信记录
                                    await fetch('https://api.dajia.pro/client/user/creator_comm_log/add', {
                                        method: 'POST',
                                        headers: {
                                            'Content-Type': 'application/json',
                                            'Authorization': `Bearer ${(await getAccountConfig()).accessToken}`, // 使用传入的账户令牌进行认证
                                            // 'x-client-type': 'web'
                                        },
                                        body: JSON.stringify(data)
                                    });

                                    sendToPopup("sendMessage", `达人${creator.handle.value}消息发送完成，当前计数: ${globalTaskState.successCount}/${globalTaskState.needSendNum}`, true)
                                } else {
                                    sendToPopup("sendMessage", `达人${creator.handle.value}消息发送失败:${result.text}，跳过`, result.work_status)
                                }
                            } else {
                                console.log(`达人${creatorId}超时未获取到发送结果`);
                            }
                            // 关闭标签页
                            chrome.tabs.remove(newTab.id);
                            if (!result.work_status) {
                                await stopGlobalTask();
                            }
                            await new Promise(resolve => setTimeout(resolve, 1000));
                            resolve();

                        } catch (error) {
                            console.error(`处理达人${creator.handle.value}时出错:`, error);
                            chrome.tabs.remove(newTab.id);
                            resolve(); // 即使出错也继续处理下一个
                        }
                    });
                });
            } catch (error) {
                console.error(`打开标签页失败:`, error);
                sendToPopup("sendMessage", `私信达人 ${creator.handle.value} 失败:${error}`, true)
            }
        }

        resetGlobalTaskState();
        await removeTaskOverlay(tab.id)
        return {
            success: true,
            data: {msg_type: 'info', time: getFormattedDate(), text: `已完成所有私信`, work_status: false}
        };


    } catch (error) {
        console.error("发送消息初始化失败:", error);
        resetGlobalTaskState();
        return {success: false, msg_type: 'result', error: error.message, message: `私信失败:${error}`};
    }

}

async function getProductList(request) {
    console.log("开始获取商品列表:", request)

    try {
        // 获取 tab
        const tab = await getActiveTab();
        if (!tab) {
            console.warn('请在游览器中打开tiktok页面并登录您需要操作的账号');
            resetSendState();
            return {success: false, error: '请在游览器中打开tiktok页面并登录您需要操作的账号'};
        }

        // 获取账户信息
        const accountResult = await getAccountInfo();
        if (!accountResult.success) {
            console.error("获取店铺信息失败");
            resetSendState();
            return {success: false, error: accountResult.error};
        }
        const accountInfo = accountResult.data;
        const oecSellerId = accountInfo.binding_seller_id ||
            accountInfo?.partner_biz_role_info?.market_list?.[0]?.type_list?.[0]?.partner_id ||
            null;
        if (!oecSellerId) {
            console.error("无法获取有效的店铺ID");
            resetSendState();
            return {success: false, error: "无法获取有效的店铺ID"};
        }

        const productList = await new Promise(resolve => {
            const requestData = {
                ...request,
                oec_seller_id: oecSellerId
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
        const tab = await getActiveTab();
        if (!tab) {
            console.warn('请在游览器中打开tiktok页面并登录您需要操作的账号');
            resetSendState();
            return {success: false, error: '请在游览器中打开tiktok页面并登录您需要操作的账号'};
        }

        let accountInfo;
        const platform = (await getAccountConfig()).platform;
        if (platform === 0) {
            // 获取店铺信息
            accountInfo = await new Promise(resolve => {
                chrome.tabs.sendMessage(tab.id, {type: "getShopInfo"}, (response) => {
                    if (response && response.success && response.data.code === 0) {
                        resolve(response.data);
                    } else {
                        resolve(null);
                    }
                });
            });

        } else if (platform === 1) {
            // 获取机构信息
            const response = await fetch('https://api-partner-va.tiktokshop.com/api/v1/affiliate/partner/info?version=1&partner_type=1&user_language=en&aid=360019&app_name=i18n_ecom_alliance&device_id=0&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+%28Windows+NT+10.0%3B+Win64%3B+x64%29+AppleWebKit%2F537.36+%28KHTML%2C+like+Gecko%29+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai', {
                method: "GET"
            })
            const accountResponse = await response.json()
            accountInfo = accountResponse.data
        } else {
            const response = await fetch('https://api-partner-va.tiktokshop.com/api/v1/affiliate/partner/info?version=1&partner_type=1&user_language=en&aid=360019&app_name=i18n_ecom_alliance&device_id=0&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+%28Windows+NT+10.0%3B+Win64%3B+x64%29+AppleWebKit%2F537.36+%28KHTML%2C+like+Gecko%29+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai', {
                method: "GET"
            })
            const accountResponse = await response.json()
            accountInfo = accountResponse.data
        }

        if (!accountInfo) {
            resetSendState();
            // 使用三元运算符根据平台类型返回不同的错误信息
            const errorMessage = platform === 0 ? '获取店铺信息失败' :
                platform === 1 ? '获取机构信息失败' :
                    '获取店铺信息失败';
            return {success: false, error: errorMessage};
        }
        return {success: true, data: accountInfo};

    } catch (e) {
        console.error("获取店铺信息失败:", e);
        return {success: false, error: e.message};
    }
}

//查找达人
async function getCreatorList(tabId, oecSellerId, needCount, msgType) {
    let allCreators = [];
    // 计算需要请求的页数
    const totalPages = Math.ceil(needCount / 12);

    while (allCreators.length < needCount && globalTaskState.currentPage < totalPages + globalTaskState.currentPage) {
        const localGlobalTaskState = await getGlobalTaskState();
        if (!localGlobalTaskState.isProcessing) {
            const successCount = globalTaskState.successCount
            resetGlobalTaskState();
            await removeTaskOverlay(tabId)
            return {
                success: true,
                data: {
                    work_status: false,
                    msg_type: 'info',
                    time: getFormattedDate(),
                    text: `任务已手动停止，已完成 ${successCount} 个邀约`
                }
            };
        }
        try {
            // 获取存储的搜索条件并更新页码
            const storedSearch = await getStoredSearchData();
            const creatorListResponse = await new Promise(resolve => {
                chrome.tabs.sendMessage(tabId, {
                    data: storedSearch,
                    type: "getCreatorList",
                    oec_seller_id: oecSellerId
                }, resolve);
            });

            if (creatorListResponse && creatorListResponse.success &&
                creatorListResponse.data.code === 0 &&
                creatorListResponse.data.creator_profile_list &&
                creatorListResponse.data.creator_profile_list.length > 0) {
                // 添加到总列表中
                allCreators = allCreators.concat(creatorListResponse.data.creator_profile_list);

                globalTaskState.currentPage++
                const nextPageSearch = {
                    ...storedSearch,
                    pagination: {
                        ...storedSearch.pagination,
                        page: globalTaskState.currentPage
                    }
                };
                await updateSearchData(nextPageSearch)
                if (msgType) {
                    sendToPopup(msgType, `获取第${globalTaskState.currentPage}页达人成功`, true)
                }

            } else {
                // 添加对success为false情况的处理
                if (creatorListResponse && !creatorListResponse.success) {
                    console.error("获取达人列表失败:", creatorListResponse.error);
                    return {
                        success: true,
                        data: {
                            work_status: false,
                            msg_type: 'info',
                            time: getFormattedDate(),
                            text: creatorListResponse.error
                        }
                    };
                } else {
                    // 如果某一页没有数据，跳出循环
                    break;
                }
            }

        } catch (error) {
            console.error("查找达人并过滤失败:", error);
            throw error;
        }
    }
    // 截取需要的数量
    return allCreators;
}

async function getBenchmarkShopId(shopName) {
    try {
        // 对店铺名称进行 URL 编码
        console.log("getBenchmarkShopId  accessToken:", (await getAccountConfig()).accessToken)
        const benchmarkShopResponse = await fetch(`https://api.dajia.pro/client/tk_user_contact/shop_info?shop_name=${shopName}&fuzzy=true`, {
            method: "GET",
            headers: {
                'Authorization': `Bearer ${(await getAccountConfig()).accessToken}`,
            }
        });

        if (!benchmarkShopResponse.ok) {
            return null
        }

        let text = await benchmarkShopResponse.text();
        const benchmarkShopData = await decryptAES(text);

        // 更严格的返回值检查
        if (benchmarkShopData.code === 200 &&
            benchmarkShopData.data &&
            benchmarkShopData.data.id) {
            return benchmarkShopData.data.id;
        }

        // 如果数据格式不对，返回 null
        console.error("店铺信息数据格式不正确:", benchmarkShopData);
        return null;
    } catch (error) {
        console.error("获取对标店铺信息失败:", error);
        // 发生异常时返回 null 而不是重新抛出错误，让调用方统一处理
        return null;
    }
}

async function getBenchmarkShopCreatorList(tabId, oecSellerId, shopId, minGMV, pageNo, pageSize) {
    if (globalTaskState.isPrefetching) return;
    if (pageNo !== 1) {
        globalTaskState.isPrefetching = true;
    }
    let allCreators = [];
    let hasMoreData = true;
    const minGMVNum = parseFloat(minGMV);
    let consecutiveEmptyCount = 0; // 添加连续空数据计数器
    const maxConsecutiveEmpty = 3; // 最大连续空数据次数

    while (allCreators.length < pageSize && hasMoreData) {
        const localGlobalTaskState = await getGlobalTaskState();
        if (!localGlobalTaskState.isProcessing) {
            console.log("收到停止请求，终止任务");
            const successCount = globalTaskState.successCount
            resetGlobalTaskState();
            await removeTaskOverlay(tabId)
            return {
                success: true,
                data: {
                    work_status: false,
                    msg_type: 'info',
                    time: getFormattedDate(),
                    text: `任务已手动停止，已完成 ${successCount} 个私信`
                }
            };
        }
        try {
            const creatorListResponse = await fetch(`https://api.dajia.pro/client/tk_user_contact/shop_creators?shop_id=${shopId}&page_no=${pageNo}&page_size=${pageSize}`, {
                method: "GET",
                headers: {
                    'Authorization': `Bearer ${(await getAccountConfig()).accessToken}`,
                },
            })
            if (!creatorListResponse.ok) {
                console.error("获取店铺推广粉丝失败");
                hasMoreData = false;
                break;
            }

            const text = await creatorListResponse.text();
            const creatorListData = await decryptAES(text);
            console.log('解密后的对标店铺达人数据:', creatorListData)
            if (creatorListData.code === 200 && creatorListData.data.list && creatorListData.data.list.length > 0) {
                // 根据minGMV筛选达人
                const filteredCreators = creatorListData.data.list.filter(creator => {
                    const revenue = parseRevenue(creator.revenue);
                    return revenue >= minGMVNum;
                });
                console.log('筛选后的对标店铺达人数据:', filteredCreators.length)

                // 重置连续空数据计数器
                if (filteredCreators.length === 0) {
                    consecutiveEmptyCount++;
                    console.log(`第${consecutiveEmptyCount}次获取到0个符合条件的达人`);

                    // 如果连续3次都获取到0个达人，则直接结束
                    if (consecutiveEmptyCount >= maxConsecutiveEmpty) {
                        console.log(`连续${maxConsecutiveEmpty}次获取到0个符合条件的达人，终止获取`);
                        hasMoreData = false;
                        break;
                    }
                } else {
                    consecutiveEmptyCount = 0; // 重置计数器
                }

                for (const creator of filteredCreators) {
                    try {
                        const storedSearch = await getStoredSearchData({
                            "query": creator.nickname,
                            "query_type": 1,
                            "filter_params": {},
                            "algorithm": 1
                        });
                        globalTaskState.currentPage = storedSearch.pagination?.page || 0;
                        const detailedCreatorList = await getCreatorList(tabId, oecSellerId, 12);
                        chrome.storage.local.remove('creatorSearchData');

                        for (let j = 0; j < detailedCreatorList.length; j++) {
                            const targetName = creator.nickname || creator.handle;
                            if (targetName && (
                                detailedCreatorList[j].handle?.value === targetName ||
                                detailedCreatorList[j].nickname?.value === targetName
                            )) {
                                console.log('找到匹配的达人：', detailedCreatorList[j]);
                                allCreators.push(detailedCreatorList[j]);
                                break;
                            }
                        }
                    } catch (error) {
                        console.error("处理单个达人数据失败:", error);
                    }
                }
                console.log('获取的标签页数据:', allCreators.length)
                pageNo++;
            } else {
                hasMoreData = false;
            }

        } catch (error) {
            console.error("查找达人并过滤失败:", error);
            throw error;
        }
    }
    return {allCreators, pageNo};
}


// 解析收入字符串，处理"万"单位和其他格式
function parseRevenue(revenueStr) {
    if (!revenueStr) return 0;

    // 去除美元符号
    let valueStr = revenueStr.replace('$', '');

    // 处理"万"单位
    if (valueStr.includes('万')) {
        const numberPart = valueStr.replace('万', '');
        const number = parseFloat(numberPart);
        return isNaN(number) ? 0 : number * 10000;
    }

    // 处理千位分隔符
    valueStr = valueStr.replace(/,/g, '');

    // 直接转换为数字
    const number = parseFloat(valueStr);
    return isNaN(number) ? 0 : number;
}

async function getCreatorDetail(tabId, creatorId, oecSellerId) {
    try {
        let data = {}
        let categoryData = {}
        const categoryResponse = await fetch(`https://starling-oversea.byteoversea.com/check_and_get_text/d6d0a9902ecb11eb8cdea93eab94775b/normal/category?lang=zh,zh-CN,en`, {
            method: 'GET',
        })
        const categoryResult = await categoryResponse.json()

        // 提取类目数据
        if (categoryResult && categoryResult.message && categoryResult.message.Data) {
            categoryData = categoryResult.message.Data
        }

        for (let i = 1; i < 4; i++) {
            const creatorDetail = await new Promise(resolve => {
                const requestData = {
                    data: {
                        "creator_oec_id": creatorId,
                        "profile_types": [i]
                    },
                    oec_seller_id: oecSellerId,
                    type: "getCreatorDetail"
                };
                chrome.tabs.sendMessage(tabId, requestData, (response) => {
                    if (response && response.success && response.data.code === 0) {
                        resolve(response.data);
                    } else {
                        resolve(null);
                    }
                });
            });
            if (creatorDetail.code === 0) {
                const creatorProfile = creatorDetail.creator_profile;
                switch (i) {
                    case 1:
                        if (creatorProfile.category && creatorProfile.category.value) {
                            const categoryValue = creatorProfile.category.value;
                            data.OneCategory = '无';
                            data.TwoCategory = '无';
                            data.ThreeCategory = '无';
                            if (categoryValue.length > 0) {
                                data.OneCategory = categoryData[categoryValue[0].starling_key] || categoryValue[0].name || '无';
                            }
                            if (categoryValue.length > 1) {
                                data.TwoCategory = categoryData[categoryValue[1].starling_key] || categoryValue[1].name || '无';
                            }
                            if (categoryValue.length > 2) {
                                data.ThreeCategory = categoryData[categoryValue[2].starling_key] || categoryValue[2].name || '无';
                            }
                        } else {
                            data.OneCategory = '无';
                            data.TwoCategory = '无';
                            data.ThreeCategory = '无';
                        }
                        data.FansNum = creatorProfile.follower_cnt.value || 0
                        break;
                    case 2:
                        let gmvRevenue = 0;
                        if (creatorProfile.med_gmv_revenue.value) {
                            gmvRevenue = creatorProfile.med_gmv_revenue.value.format;
                        } else {
                            gmvRevenue = creatorProfile.med_gmv_revenue_range.value;
                        }
                        data.GmvRevenue = gmvRevenue;
                        data.FulfillmentRate = creatorProfile.sample_fulfillment_rate.value || 0
                        let VideoGpm = 0;
                        if (creatorProfile.ec_video_gpm.value) {
                            VideoGpm = creatorProfile.ec_video_gpm.value.minimal_format
                        } else {
                            VideoGpm = creatorProfile.video_gpm_range.value
                        }
                        data.VideoGpm = VideoGpm
                        break;
                    case 3:
                        if (creatorProfile.follower_genders_v2 && creatorProfile.follower_genders_v2.value) {
                            const genderData = creatorProfile.follower_genders_v2.value;
                            data.MaleRatio = 0;
                            data.FemaleRatio = 0;
                            for (let j = 0; j < genderData.length; j++) {
                                const genderItem = genderData[j];
                                if (genderItem.key === 'male') {
                                    data.MaleRatio = genderItem.value || 0;
                                } else if (genderItem.key === 'female') {
                                    data.FemaleRatio = genderItem.value || 0;
                                }
                            }
                        } else {
                            data.MaleRatio = 0;
                            data.FemaleRatio = 0;
                        }

                        if (creatorProfile.follower_ages_v2 && creatorProfile.follower_ages_v2.value) {
                            const ageData = creatorProfile.follower_ages_v2.value;
                            data.Age18_24 = 0;
                            data.Age25_34 = 0;
                            data.Age35_44 = 0;
                            data.Age45_54 = 0;
                            data.Age55Plus = 0;
                            for (let j = 0; j < ageData.length; j++) {
                                const ageItem = ageData[j];
                                switch (ageItem.key) {
                                    case "18-24":
                                        data.Age18_24 = ageItem.value || 0;
                                        break;
                                    case "25-34":
                                        data.Age25_34 = ageItem.value || 0;
                                        break;
                                    case "35-44":
                                        data.Age35_44 = ageItem.value || 0;
                                        break;
                                    case "45-54":
                                        data.Age45_54 = ageItem.value || 0;
                                        break;
                                    case "55+":
                                        data.Age55Plus = ageItem.value || 0;
                                        break;
                                }
                            }
                        } else {
                            data.Age18_24 = 0;
                            data.Age25_34 = 0;
                            data.Age35_44 = 0;
                            data.Age45_54 = 0;
                            data.Age55Plus = 0;
                        }
                        break;
                }
            }
        }
        return {success: true, data: data};
    } catch (e) {
        console.error("获取达人详情数据失败:", e);
        return {success: false, error: e.message};
    }
}

async function prefetchNextCreatorBatch(tabId, oecSellerId, needCount, msgType) {
    if (globalTaskState.isPrefetching) return;

    globalTaskState.isPrefetching = true;

    console.log(`开始预获取下一批达人数据...`)

    let allCreators = [];
    // 计算需要请求的页数
    const totalPages = Math.ceil(needCount / 12);

    while (allCreators.length < needCount && globalTaskState.currentPage < totalPages + globalTaskState.currentPage) {
        const localGlobalTaskState = await getGlobalTaskState();
        if (!localGlobalTaskState.isProcessing) {
            console.log("收到停止请求，终止预获取下一批达人数据任务");
            const successCount = globalTaskState.successCount
            resetGlobalTaskState();
            await removeTaskOverlay(tabId)
            return {
                success: true,
                data: {
                    work_status: false,
                    msg_type: 'info',
                    time: getFormattedDate(),
                    text: `任务已手动停止，已完成 ${successCount} 个邀约`
                }
            };
        }
        try {
            // 获取存储的搜索条件并更新页码
            const storedSearch = await getStoredSearchData();
            const creatorListResponse = await new Promise(resolve => {
                chrome.tabs.sendMessage(tabId, {
                    data: storedSearch,
                    type: "getCreatorList",
                    oec_seller_id: oecSellerId
                }, resolve);
            });

            if (creatorListResponse && creatorListResponse.success &&
                creatorListResponse.data.code === 0 &&
                creatorListResponse.data.creator_profile_list &&
                creatorListResponse.data.creator_profile_list.length > 0) {
                // 添加到总列表中
                allCreators = allCreators.concat(creatorListResponse.data.creator_profile_list);

                globalTaskState.currentPage++
                const nextPageSearch = {
                    ...storedSearch,
                    pagination: {
                        ...storedSearch.pagination,
                        page: globalTaskState.currentPage
                    }
                };
                await updateSearchData(nextPageSearch)
                sendToPopup(msgType, `预获取第${globalTaskState.currentPage}页达人成功`, true)

            } else {
                // 如果某一页没有数据，跳出循环
                break;
            }

        } catch (error) {
            console.error("查找达人并过滤失败:", error);
            throw error;
        }
    }
    // 截取需要的数量
    return allCreators
}

//过滤达人
async function filterCreators(creatorList, shopId, request, filterType) {
    const storedSearch = await getStoredSearchData();
    let data = {};
    let url = 'https://api.dajia.pro';
    switch (filterType) {
        case 'invitation_filter'://邀约过滤
            data = {
                ...storedSearch,
                "invitation_filter": {
                    "creators": creatorList.map(item => item.creator_oecuid.value),
                    "products": request.invitation_group.product_list.map(product => product.product_id),
                    "shop_id": shopId,
                    "interval": request.send_message.filter_day
                }
            }
            url += '/client/tk_creator/filter_uninvited';
            break;
        case 'cooling_filter'://私信过滤
            data = {
                ...storedSearch,
                "cooling_filter": {
                    "creator_id": creatorList.map(item => item.creator_oecuid.value),
                    "shop_id": shopId,
                    "interval": request.send_message.filter_day
                }
            }
            url += '/client/tk_creator/filter_cooled';
            break;
    }


    try {
        // 将达人列表发送给自己服务器aip接口，获得去重后的达人列表
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${(await getAccountConfig()).accessToken}`, // 使用传入的账户令牌进行认证
                // 'x-client-type': 'web'
            },
            body: JSON.stringify(data)
        });

        if (!response.ok) {
            throw new Error(`API请求失败: ${response.status} ${response.statusText}`);
        }

        // 获取响应文本
        const text = await response.text();

        try {
            const decryptedData = await decryptAES(text);
            if (decryptedData !== text && decryptedData.code === 200 &&
                decryptedData.data && Array.isArray(decryptedData.data.filtered)) {
                const filteredCreators = creatorList.filter(creator =>
                    decryptedData.data.filtered.includes(creator.creator_oecuid.value)
                );
                return filteredCreators;
            } else {
                console.warn('解密后数据格式不正确，返回所有达人');
                return creatorList;
            }
        } catch (decryptError) {
            console.warn('解密失败，返回原文本:', text);
            return creatorList;
        }
    } catch (error) {
        console.error('过滤达人失败:', error);
        return creatorList;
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

async function resolveInvitationGroup(tabId, data, oecSellerId) {
    try {
        return await new Promise((resolve, reject) => {
            chrome.tabs.sendMessage(tabId, {
                    data: data,
                    type: "resolveInvitationGroup",
                    oec_seller_id: oecSellerId
                }, (response) => {
                    if (chrome.runtime.lastError) {
                        reject(chrome.runtime.lastError);
                    } else if (response && response.success) {
                        resolve(response.data);
                    } else {
                    }
                }
            )
        })
    } catch (error) {
        console.error("解析分组失败:", error);
        throw error;
    }
}

async function createInvitationGroupWithRetry(tabId, invitationGroupData, oecSellerId, creatorList) {
    let invitationId;
    // 创建一个副本用于遍历，避免在遍历时修改原数组
    const creatorsToTry = [...creatorList];

    for (let i = 0; i < creatorsToTry.length; i++) {
        const localGlobalTaskState = await getGlobalTaskState();
        if (!localGlobalTaskState.isProcessing) {
            console.log("收到停止请求，终止邀约任务");
            const successCount = globalTaskState.successCount
            resetGlobalTaskState();
            await removeTaskOverlay(tabId)
            return {
                success: true,
                data: {
                    work_status: false,
                    msg_type: 'info',
                    time: getFormattedDate(),
                    text: `任务已手动停止，已完成 ${successCount} 个邀约`
                }
            };
        }

        const creator = creatorsToTry[i];
        const creatorId = creator.creator_oecuid.value;

        try {
            // 更新邀请数据中的初始达人信息
            const updatedInvitationData = {
                invitation_group: {
                    ...invitationGroupData,
                    creator_id_list: [
                        {
                            base_info: {
                                creator_id: "",
                                nick_name: "",
                                creator_oec_id: creatorId
                            }
                        }
                    ]
                }
            };

            console.log(`尝试使用达人 ${creator.handle.value} / id: ${creatorId} 创建分组`);
            const result = await createInvitationGroup(tabId, updatedInvitationData, oecSellerId);
            console.log(`创建结果:`, result);
            switch (result.code) {
                case 0:
                    // 检查是否存在 data.invitation.id
                    if (result.data && result.data.invitation && result.data.invitation.id) {
                        invitationId = result.data.invitation.id;
                        console.log(`创建成功，返回的邀请id: ${result.data.invitation.id}`);
                        // 从原始列表中移除已使用的达人
                        const indexInOriginal = creatorList.findIndex(c => c.creator_oecuid.value === creatorId);
                        if (indexInOriginal > -1) {
                            creatorList.splice(indexInOriginal, 1);
                        }
                        return {
                            success: true,
                            data: {work_status: true, invitation_id: invitationId, creator_list: creatorList}
                        };
                    } else {
                        if (result.data && result.data.conflict_list && Array.isArray(result.data.conflict_list)) {
                            for (const conflict of result.data.conflict_list) {
                                const resolveData = {
                                    "resolve_type": 1,  // 根据API要求设置resolve_type
                                    "group_pair": [{
                                        "invitation_group_id": conflict.id,  // 冲突的邀约组ID
                                        "creator_id": conflict.creator_id_list[0].base_info.creator_oec_id  // 达人ID
                                    }]
                                };

                                try {
                                    await resolveInvitationGroup(tabId, resolveData, oecSellerId);
                                    console.log(`成功解决邀约冲突，邀约组ID: ${conflict.id}`);
                                } catch (resolveError) {
                                    console.error(`解决邀约冲突失败，邀约组ID: ${conflict.id}`, resolveError);
                                }
                            }
                            // 解决冲突后重新尝试创建分组
                            console.log(`解决冲突后重新尝试创建分组`);
                            i--; // 重新尝试当前达人
                            continue;
                        } else {
                            // 如果没有冲突列表，按照原来的逻辑处理
                            const indexInOriginal = creatorList.findIndex(c => c.creator_oecuid.value === creatorId);
                            if (indexInOriginal > -1) {
                                creatorList.splice(indexInOriginal, 1);
                            }
                            continue;
                        }
                    }

                case 98001004:
                    return {
                        success: true,
                        data: {
                            msg_type: 'info',
                            work_status: false,
                            text: '无效邮箱，请核对您的邮箱是否正确',
                            time: getFormattedDate(),
                        }
                    };

                case 16024019:
                    return {
                        success: true,
                        data: {
                            msg_type: 'info',
                            work_status: false,
                            text: "创建分组失败，剩余达人接触次数不足，请检查",
                            time: getFormattedDate(),
                        }
                    };

                case 16024021:
                    sendToPopup("targetInvitation", `创建分组失败：邀请中创建者的数量超过了关注者的限制，跳过达人 ${creator.handle.value}，正在尝试下一个达人`, true);
                    const index16024019 = creatorList.findIndex(c => c.creator_oecuid.value === creatorId);
                    if (index16024019 > -1) {
                        creatorList.splice(index16024019, 1);
                    }
                    continue;

                case 50001702:  // 添加对50001702错误码的处理
                    return {
                        success: true,
                        data: {
                            msg_type: 'info',
                            work_status: false,
                            text: "创建分组失败：目标邀约包含不可用的产品",
                            time: getFormattedDate(),
                        }
                    };

                default:
                    sendToPopup("targetInvitation", `创建分组失败：${result.data?.message || '未知错误'}，跳过达人 ${creator.handle.value}，正在尝试下一个达人`, true);
                    const indexDefault = creatorList.findIndex(c => c.creator_oecuid.value === creatorId);
                    if (indexDefault > -1) {
                        creatorList.splice(indexDefault, 1);
                    }
            }

        } catch (error) {
            sendToPopup("targetInvitation", `创建分组异常：${error}，跳过达人 ${creator.handle.value}，正在尝试下一个达人`, true);
            const indexError = creatorList.findIndex(c => c.creator_oecuid.value === creatorId);
            if (indexError > -1) {
                creatorList.splice(indexError, 1);
            }
        }
    }

    return {
        success: true,
        data: {msg_type: 'info', work_status: true, text: "该页达人已全部邀约过", creator_list: creatorList}
    };
}


// 邀约达人到指定分组
async function inviteCreatorsToGroup(tabId, creatorId, groupId, oecSellerId) {
    try {
        return await new Promise((resolve, reject) => {
            chrome.tabs.sendMessage(tabId, {
                    type: "inviteCreatorsToGroup",
                    data: {
                        "group_id": groupId,
                        "creator_ids": [creatorId]
                    },
                    oec_seller_id: oecSellerId
                }, (response) => {
                    if (chrome.runtime.lastError) {
                        reject(chrome.runtime.lastError);
                    } else if (response && response.success) {
                        resolve(response.data);
                    } else {
                        reject(new Error("邀约失败"));
                    }
                }
            )
        })
    } catch (e) {
        console.error("邀约失败:", e);
        throw e;
    }
}

async function initTargetInvitation(tabId, oecSellerId) {
    try {
        const invitationIds = await new Promise((resolve, reject) => {
            chrome.tabs.sendMessage(tabId, {
                type: "initTargetInvitation",
                oec_seller_id: oecSellerId
            }, (response) => {
                if (chrome.runtime.lastError) {
                    reject(chrome.runtime.lastError);
                } else if (response && response.success) {
                    resolve(response.data); // 这里应该是包含邀请组 ID 的数组
                } else {
                    reject(new Error("初始化失败: " + (response?.error || "未知错误")));
                }
            });
        });
        console.log('初始化邀约:', invitationIds)
        if (invitationIds.length > 0) {
            const data = {
                invitations: invitationIds, // 使用获取到的 ID 列表
                shop_id: oecSellerId
            }
            const response = await fetch(`https://api.dajia.pro/client/user/creator_collab_log/invalidate`, {
                method: "PUT",
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${(await getAccountConfig()).accessToken}`, // 使用传入的账户令牌进行认证
                    // 'x-client-type': 'web'
                },
                body: JSON.stringify(data)
            });
            if (!response.ok) {
                console.error("初始化邀约失败");
            }
            const text = await response.text();
            const responseData = await decryptAES(text);
            console.log('解密后的初始化邀约:', responseData)
        }

    } catch (e) {
        console.error("初始化失败:", e);
        throw e;
    }
}

async function targetInvitation(request) {
    console.log("开始邀约:", request)
    // 数据验证
    if (!request || !request.send_message) {
        console.error("请求数据不完整，缺少send_message");
        return {
            success: false,
            msg_type: 'result',
            error: '请求数据不完整，缺少send_message',
            message: '请求数据不完整，请填写必填项'
        };
    }

    const isBenchmarkShop = request.send_message.is_benchmark_shop || false;
    globalTaskState.needSendNum = request.send_message.need_send_num || 0;
    if (!isBenchmarkShop && globalTaskState.needSendNum <= 0) {
        console.error("need_send_num必须大于0");
        resetGlobalTaskState();
        return {success: false, msg_type: 'result', error: '发送数量不能为0', message: '请输入发需送达人数量'};
    }

    try {
        // 获取 tab
        const tab = await getActiveTab();
        if (!tab) {
            console.warn('请在游览器中打开tiktok页面并登录您需要操作的账号，如已登录，请刷新tiktok页面。');
            resetGlobalTaskState();
            return {
                success: false,
                error: '请在游览器中打开tiktok页面并登录您需要操作的账号，如已登录，请刷新tiktok页面。'
            };
        }

        updateGlobalTaskState({
            isProcessing: true,    // 是否正在处理中，防止并发问题
            tabId: tab.id,
            taskName: 'targetInvitation',
        })

        // 获取账户信息
        const accountResult = await getAccountInfo();
        if (!accountResult.success) {
            console.error("获取店铺信息失败");
            resetGlobalTaskState();
            return {success: false, error: accountResult.error};
        }
        const accountInfo = accountResult.data;
        const oecSellerId = accountInfo.binding_seller_id

        let invitationId = null //分组id
        let invitationNum = 0//分组已邀请数量
        let creatorList = [] //达人列表
        let nextCreatorBatch = []//预获取达人
        let benchmarkCreatorPageNo = 1 //店铺推广达人分页
        let benchmarkShopMaxNum = isBenchmarkShop ? request.shopData.length : 0;//需要查询的最大店铺数量
        let benchmarkShop = 0//店铺下标
        let benchmarkShopId;//对标店铺id
        let minGMV;


        sendToPopup("targetInvitation", `开始创建邀约任务`, true)
        await injectTaskOverlay(tab.id, "stopTargetInvitation")
        sendToPopup("targetInvitation", `正在初始化邀约任务，请稍等...`, true)
        await initTargetInvitation(tab.id, oecSellerId)
        sendToPopup("targetInvitation", `邀约初始化完成`, true)

        while (isBenchmarkShop || globalTaskState.successCount < globalTaskState.needSendNum) {
            // 检查是否请求停止
            const localGlobalTaskState = await getGlobalTaskState();
            if (!localGlobalTaskState.isProcessing) {
                console.log("收到停止请求，终止邀约任务");
                const successCount = globalTaskState.successCount
                resetGlobalTaskState();
                await removeTaskOverlay(tab.id)
                return {
                    success: true,
                    data: {
                        work_status: false,
                        msg_type: 'info',
                        time: getFormattedDate(),
                        text: `任务已手动停止，已完成 ${successCount} 个邀约`
                    }
                };
            }

            if (creatorList.length === 0) {
                sendToPopup("targetInvitation", `开始获取达人，请稍等`, true)
                if (nextCreatorBatch.length > 0) {
                    creatorList = nextCreatorBatch
                    nextCreatorBatch = []
                    globalTaskState.isPrefetching = false;
                } else {
                    if (isBenchmarkShop && benchmarkShop < benchmarkShopMaxNum) {
                        globalTaskState.isPrefetching = false;
                        const benchmarkShopInfo = request.shopData[benchmarkShop]
                        const shopName = benchmarkShopInfo.shopName
                        minGMV = benchmarkShopInfo.minGMV
                        sendToPopup("targetInvitation", `开始获取对标店铺${shopName}的ID，请稍等`, true)
                        benchmarkShopId = await getBenchmarkShopId(shopName)
                        if (!benchmarkShopId) {
                            sendToPopup("targetInvitation", `未找到店铺[${shopName}]的ID，跳过该店铺`, true)
                            benchmarkShop++
                            continue
                        }
                        sendToPopup("targetInvitation", `获取对标店铺${shopName}的ID成功`, true)
                        sendToPopup("targetInvitation", `开始获取对标店铺${shopName}推广金额在${minGMV}以上的达人，请稍等`, true)

                        try {
                            const result = await getBenchmarkShopCreatorList(tab.id, oecSellerId, benchmarkShopId, minGMV, benchmarkCreatorPageNo, 50)
                            if (result.allCreators.length === 0) {
                                sendToPopup("targetInvitation", `获取店铺[${shopName}]达人列表数量为0，跳过该店铺`, true)
                                benchmarkShop++
                                continue
                            }
                            creatorList = result.allCreators
                            benchmarkCreatorPageNo = result.pageNo
                            console.log(`获取对标达人数量：`, creatorList.length)
                            console.log(`获取的达人信息：`, creatorList)
                        } catch (error) {
                            console.error("获取对标店铺达人列表失败:", error)
                            sendToPopup("targetInvitation", `获取店铺[${shopName}]达人列表失败，跳过该店铺`, true)
                            // 可以选择跳过该店铺或终止任务
                            benchmarkShop++
                            continue
                        }

                    } else if (!isBenchmarkShop) {
                        const storedSearch = await getStoredSearchData(request.search_creator);
                        globalTaskState.currentPage = storedSearch.pagination?.page || 0;

                        // 计算需要获取的达人数量：固定9页(108个)或need_send_num，取较小值
                        const needCount = Math.min(108, globalTaskState.needSendNum);
                        creatorList = await getCreatorList(tab.id, oecSellerId, needCount, "targetInvitation")
                        if (creatorList.success) {
                            await removeTaskOverlay(tab.id)
                            return creatorList
                        }
                    }
                }
                sendToPopup("targetInvitation", `获取到${creatorList.length}个达人`, true)
                sendToPopup("targetInvitation", `开始去除邀约过的达人`, true)

                //通过api过滤重复达人
                creatorList = await filterCreators(creatorList, oecSellerId, request, "invitation_filter")
                sendToPopup("targetInvitation", `去重后剩余${creatorList.length}个达人`, true)
            }

            if (!globalTaskState.isPrefetching) {
                if (isBenchmarkShop) {
                    getBenchmarkShopCreatorList(tab.id, oecSellerId, benchmarkShopId, minGMV, benchmarkCreatorPageNo, 50).then(result => {
                        if (result.allCreators.length === 0) {
                            benchmarkShop++
                            benchmarkCreatorPageNo = 1
                        }
                        nextCreatorBatch = result.allCreators;
                    })
                } else if (!isBenchmarkShop) {
                    const needCount = Math.min(108, globalTaskState.needSendNum);
                    prefetchNextCreatorBatch(tab.id, oecSellerId, needCount, "targetInvitation").then(result => {
                        nextCreatorBatch = result;
                    });
                }
            }

            //检查分组邀请数量
            if (invitationNum >= 50 || invitationId === null) {
                // 使用达人列表中的达人依次尝试创建分组
                const groupCreationResult = await createInvitationGroupWithRetry(tab.id, request.invitation_group, oecSellerId, creatorList);

                if (!groupCreationResult.data.work_status) {
                    console.error("所有达人都尝试创建分组失败");
                    resetGlobalTaskState();
                    await removeTaskOverlay(tab.id)
                    return groupCreationResult;
                }
                if (groupCreationResult.data.creator_list.length <= 0) {
                    sendToPopup("targetInvitation", `这批达人已加入其他邀约分组，正重新获取下一批达人...`, true)
                    continue
                }

                invitationId = groupCreationResult.data.invitation_id;
                creatorList = groupCreationResult.data.creator_list;
                sendToPopup("targetInvitation", `创建邀约分组成功，分组id: ${invitationId}`, true)
                globalTaskState.successCount++;
                invitationNum = 1;
                sendToPopup("targetInvitation", `创建分组后剩余${creatorList.length}个达人`, true)
                // 保存分组信息到服务器
                // await saveGroupInfoToServer(invitationId, oecSellerId, request);

            }

            if (creatorList.length === 0 && invitationId != null) {
                continue
            }

            // 从达人列表中取出一个达人进行邀请
            const creator = creatorList.shift(); // 取出第一个达人
            const creatorId = creator.creator_oecuid.value;

            try {
                // 邀请达人到分组
                const inviteResult = await inviteCreatorsToGroup(tab.id, creatorId, invitationId, oecSellerId)
                console.log(`邀请结果:`, inviteResult)

                // 更新邀请计数
                if (inviteResult && inviteResult.code === 0) {
                    let data = {};
                    if (inviteResult.data && inviteResult.data.success_cnt && inviteResult.data.success_cnt > 0) {
                        globalTaskState.successCount++;
                        data = {
                            "invitation_id": invitationId,
                            "shop_id": oecSellerId,
                            "creators": [oecSellerId],
                            "products": request.invitation_group.product_list.map(product => product.product_id)
                        };
                        invitationNum++;
                        sendToPopup("targetInvitation", `成功邀请达人: ${creator.handle.value} 到分组: ${invitationId}`, true)
                        sendToPopup("targetInvitation", `总邀请成功数量: ${globalTaskState.successCount}/${isBenchmarkShop ? '∞' : globalTaskState.needSendNum}`, true)
                        sendToPopup("targetInvitation", `当前分组已邀请数量: ${invitationNum}/50`, true)
                        console.log(`成功邀请达人: ${creator.handle.value} 到分组: ${invitationId}`)
                        console.log(`总邀请成功数量: ${globalTaskState.successCount}/${isBenchmarkShop ? '∞' : globalTaskState.needSendNum}`)
                        console.log(`当前分组已邀请数量: ${invitationNum}/50`)
                    } else if (inviteResult.data && inviteResult.data.conflict_list && Array.isArray(inviteResult.data.conflict_list)) {
                        for (const conflict of inviteResult.data.conflict_list) {
                            const resolveData = {
                                "resolve_type": 1,  // 根据API要求设置resolve_type
                                "group_pair": [{
                                    "invitation_group_id": conflict.id,  // 冲突的邀约组ID
                                    "creator_id": conflict.creator_id_list[0].base_info.creator_oec_id  // 达人ID
                                }]
                            };

                            try {
                                await resolveInvitationGroup(tab.id, resolveData, oecSellerId);
                                console.log(`成功解决邀约冲突，邀约组ID: ${conflict.id}`);
                            } catch (resolveError) {
                                console.error(`解决邀约冲突失败，邀约组ID: ${conflict.id}`, resolveError);
                            }
                        }
                        creatorList.unshift(creator);
                    }

                    if (Object.keys(data).length > 0) {
                        const response = await fetch('https://api.dajia.pro/client/user/creator_collab_log', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${(await getAccountConfig()).accessToken}`, // 使用传入的账户令牌进行认证
                                // 'x-client-type': 'web'
                            },
                            body: JSON.stringify(data)
                        });

                        if (!response.ok) {
                            console.error(`保存分组信息到服务器失败: ${response.status} ${response.statusText}`);
                        }

                        const text = await response.text();

                        try {
                            const decryptedData = await decryptAES(text);
                            console.log('解密后的数据:', decryptedData)
                        } catch (decryptError) {
                            console.warn('解密失败，返回原文本:', text);
                        }
                    }
                } else if (inviteResult && inviteResult.code === 16024021) {
                    sendToPopup("targetInvitation", `邀请达人 ${creator.handle.value} 失败：邀请中创建者的数量超过了关注者的限制`, true);
                } else if (inviteResult && inviteResult.code === 98001004) {
                    console.log(`当前分组已满，需要创建新分组`)
                    sendToPopup("targetInvitation", `当前分组已满，等待创建新分组`, true)
                    // 设置invitationId为null，下次循环会创建新分组
                    invitationId = null;
                    // 将当前达人重新放回队列开头，以便在新分组中邀请
                    creatorList.unshift(creator);
                } else {
                    console.error(`邀请达人 ${creator.handle.value} 出现未知错误:`, inviteResult);
                    sendToPopup("targetInvitation", `邀请达人 ${creator.handle.value} 出现未知错误:${inviteResult}`, true);
                }

            } catch (error) {
                console.error(`邀请达人 ${creator.handle.value} 失败:`, error)
                sendToPopup("targetInvitation", `邀请达人 ${creator.handle.value} 失败:${error}`, true)
                // 继续处理下一个达人
            }
        }

        resetGlobalTaskState();
        await removeTaskOverlay(tab.id)
        return {
            success: true,
            data: {msg_type: 'info', time: getFormattedDate(), text: `已完成所有邀约`, work_status: false}
        };

    } catch (error) {
        console.error("邀约失败:", error);
        resetGlobalTaskState();
        return {success: false, msg_type: 'result', error: error.message, message: `邀约失败:${error}`};
    }
}

//数据采集
async function creatorsCollect(request) {
    console.log('开始数据采集')
    // 数据验证
    if (!request || request.length <= 0) {
        return {
            success: false,
            msg_type: 'result',
            error: '请添加需要查询的达人',
            message: '请添加需要查询的达人'
        };
    }

    // 初始化统计变量
    let totalProcessed = 0;  // 总处理人数
    let successCount = 0;    // 成功次数
    let failCount = 0;       // 失败次数
    let creatorDetails = []; // 存储达人详情

    try {
        // 获取 tab
        const tab = await getActiveTab();
        if (!tab) {
            console.warn('请在游览器中打开tiktok页面并登录您需要操作的账号');
            resetGlobalTaskState();
            return {success: false, error: '请在游览器中打开tiktok页面并登录您需要操作的账号'};
        }

        updateGlobalTaskState({
            isProcessing: true,    // 是否正在处理中，防止并发问题
            tabId: tab.id,
            taskType: 'creatorsCollect',
        })

        // 获取账户信息
        const accountResult = await getAccountInfo();
        if (!accountResult.success) {
            console.error("获取店铺信息失败");
            resetGlobalTaskState();
            return {success: false, error: accountResult.error};
        }
        const accountInfo = accountResult.data;
        const oecSellerId = accountInfo.binding_seller_id ||
            accountInfo?.partner_biz_role_info?.market_list?.[0]?.type_list?.[0]?.partner_id ||
            null;
        if (!oecSellerId) {
            console.error("无法获取有效的店铺ID");
            resetGlobalTaskState();
            return {success: false, error: "无法获取有效的店铺ID"};
        }

        totalProcessed = request.length;

        // 循环处理达人列表
        for (let i = 0; i < totalProcessed; i++) {
            // 检查是否请求停止
            const localGlobalTaskState = await getGlobalTaskState();
            console.log("localGlobalTaskState:", localGlobalTaskState)
            if (!localGlobalTaskState.isProcessing) {
                console.log("收到停止请求，终止数据采集任务");
                resetGlobalTaskState();
                return {
                    success: true,
                    data: {
                        msg_type: 'result',
                        work_status: false,
                        time: getFormattedDate(),
                        text: {
                            total: totalProcessed,
                            success: successCount,
                            fail: failCount,
                            creator_detail: creatorDetails
                        }
                    }
                };
            }

            const creatorName = request[i];

            try {
                // 查询达人
                const storedSearch = await getStoredSearchData({
                    "query": creatorName,
                    "query_type": 1,
                    "filter_params": {},
                    "algorithm": 1
                });
                globalTaskState.currentPage = storedSearch.pagination?.page || 0;
                const creatorList = await getCreatorList(tab.id, oecSellerId, 12);
                chrome.storage.local.remove('creatorSearchData');
                let found = false;
                for (let j = 0; j < creatorList.length; j++) {
                    if (creatorList[j].handle?.value === creatorName || creatorList[j].nickname?.value === creatorName) {
                        // 获取达人详情
                        const detailResult = await getCreatorDetail(tab.id, creatorList[j].creator_oecuid.value, oecSellerId);
                        console.log(`获取达人 ${creatorName} 详情成功:`, detailResult);
                        if (detailResult && detailResult.success) {
                            let VideoGmvRate = 0
                            let LiveGmvRate = 0
                            if (creatorList[j].med_gmv_revenue.value) {
                                if (creatorList[j].med_gmv_revenue.value.value !== '' && creatorList[j].med_gmv_revenue.value.value !== '0') {
                                    if (creatorList[j].video_gmv.value.value !== '' && creatorList[j].video_gmv.value.value !== '0') {
                                        VideoGmvRate = parseFloat(creatorList[j].video_gmv.value.value) / parseFloat(creatorList[j].med_gmv_revenue.value.value)
                                    }
                                    if (creatorList[j].live_gmv.value.value !== '' && creatorList[j].live_gmv.value.value !== '0') {
                                        LiveGmvRate = parseFloat(creatorList[j].live_gmv.value.value) / parseFloat(creatorList[j].med_gmv_revenue.value.value)
                                    }
                                }
                            }

                            detailResult.data = {
                                ...detailResult.data,
                                VideoPlayCnt: creatorList[j].video_play_cnt_med.value,
                                VideoGmvRate: VideoGmvRate,
                                LiveGmvRate: LiveGmvRate,
                            }
                            successCount++;
                            found = true;
                            // 保存达人详情
                            creatorDetails.push({
                                nickname: creatorName,
                                detail: detailResult.data
                            });
                        }
                        break;
                    }
                }
                if (!found) {
                    failCount++;
                    creatorDetails.push({
                        nickname: creatorName,
                        detail: {}
                    });
                    console.log(`达人 ${creatorName} 昵称不匹配`);
                }

                // 每处理5个达人发送一次进度消息
                if ((i + 1) % 5 === 0 || i === totalProcessed - 1) {
                    sendToPopup("creatorsCollect",
                        {
                            total: totalProcessed,
                            success: successCount,
                            fail: failCount,
                            creator_detail: creatorDetails
                        },
                        true);
                }

            } catch (error) {
                failCount++;
                console.error(`处理达人 ${creatorName} 时出错:`, error);

            }
        }

        // 任务完成，发送最终结果
        resetGlobalTaskState();
        return {
            success: true,
            data: {
                msg_type: 'result',
                work_status: false,
                time: getFormattedDate(),
                text: {
                    total: totalProcessed,
                    success: successCount,
                    fail: failCount,
                    creator_detail: creatorDetails
                }
            }
        };

    } catch (e) {
        console.error("数据采集失败:", e);
        return {
            success: false,
            msg_type: 'result',
        }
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
            sendMessage(request.data).then(r => sendResponse(r))
            return true;

        case "stopSendMessage":
        case "stopTargetInvitation":
        case "stopCreatorsCollect":
        case "stopGlobalTask":
            stopGlobalTask().then(r => {
                if (r && r.type) {
                    sendResponse({...r, type: r.type});
                } else {
                    sendResponse(r);
                }
            });
            return true;

        case "getProductList":
            getProductList(request).then(result => {
                sendResponse(result);
            });
            return true;

        case "targetInvitation"://邀约
            targetInvitation(request.data).then(result => {
                sendResponse(result);
            });
            return true;

        case "creatorsCollect":
            creatorsCollect(request.data).then(result => {
                sendResponse(result);
            });
            return true;

    }
});

function sendToPopup(msg_type, text = {}, workStatus) {
    // 获取所有popup页面
    chrome.runtime.sendMessage({
        type: 'sendMessage',
        msg_type: msg_type,
        data: {
            "success": true,
            "data": {
                "work_status": workStatus,
                "msg_type": "info",
                "time": getFormattedDate(),
                "text": text
            }
        },
        timestamp: Date.now()
    }, (response) => {
        if (chrome.runtime.lastError) {
            // 忽略popup未打开的错误
            console.log('popup可能未打开，状态消息发送失败');
        }
    });
}

function getFormattedDate() {
    return new Date().toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    }).replace(/\//g, '-');
}

// 监听扩展图标点击事件，在新窗口中打开popup.html
chrome.action.onClicked.addListener((tab) => {
    // 在新窗口中打开popup.html
    // 注意：在service worker中不能使用screen对象，所以不指定left和top
    // Chrome会默认在屏幕居中位置打开窗口
    chrome.storage.local.remove('creatorSearchData');
    chrome.storage.local.remove('messageSendResult');
    chrome.system.display.getInfo((displays) => {
        if (displays && displays.length > 0) {
            // 获取主显示器信息
            const primaryDisplay = displays.find(display => display.isActive) || displays[0];
            const screenWidth = primaryDisplay.bounds.width;
            const screenHeight = primaryDisplay.bounds.height;

            // 计算90%尺寸
            const popupWidth = Math.round(screenWidth * 0.9);
            const popupHeight = Math.round(screenHeight * 0.9);

            // 计算居中位置
            const left = Math.round((screenWidth - popupWidth) / 2);
            const top = Math.round((screenHeight - popupHeight) / 2);

            chrome.windows.create({
                url: 'popup.html',
                type: 'popup',
                width: popupWidth,
                height: popupHeight,
                left: left,
                top: top
            }, (window) => {
                console.log('新窗口已创建:', window.id);
            });
        } else {
            // 备用方案
            chrome.windows.create({
                url: 'popup.html',
                type: 'popup',
                width: 850,
                height: 650
            });
        }
    });
});

// 监听标签页更新事件，检测页面刷新
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    // 检查是否是我们关心的域名
    const isTikTokShop = tab.url && (
        tab.url.includes('tiktokshopglobalselling.com') ||
        tab.url.includes('tiktokshop.com') ||
        tab.url.includes('tiktok.com')
    );

    if (isTikTokShop && changeInfo.status === 'loading') {
        // 页面开始加载，可能是刷新或导航
        console.log(`检测到标签页 ${tabId} 正在加载`);

        // 检查是否有正在进行的任务关联到这个标签页
        const taskState = await getGlobalTaskState();
        if (taskState && taskState.isProcessing && taskState.tabId === tabId) {
            console.log('页面刷新时检测到正在进行的任务，停止任务');
            await stopGlobalTask();
        }
    }
});

// 监听标签页移除事件
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
    console.log(`标签页 ${tabId} 被移除`);

    // 检查被移除的标签页是否是正在执行任务的标签页
    const taskState = await getGlobalTaskState();
    if (taskState.isProcessing && taskState.tabId === tabId) {
        console.log(`正在执行任务的标签页 ${tabId} 被关闭，停止任务`);
        // 停止当前任务
        await stopGlobalTask();
    }
});


// 添加AES解密函数（适配Go后端加密方式）
const decryptAES = async (encryptedText) => {
    try {
        // 将Base64编码的密文转换为字节数组
        const key = 'BNuiM8RnI9CPlX0k';
        const encryptedData = Uint8Array.from(atob(encryptedText), c => c.charCodeAt(0));

        // 导入密钥
        const keyBytes = new TextEncoder().encode(key);
        const cryptoKey = await crypto.subtle.importKey(
            'raw',
            keyBytes.slice(0, 16), // AES-128只需要前16字节
            {name: 'AES-CBC'},
            false,
            ['decrypt']
        );

        // IV是密钥的前16字节
        const iv = keyBytes.slice(0, 16);

        // 解密数据
        const decrypted = await crypto.subtle.decrypt(
            {name: 'AES-CBC', iv: iv},
            cryptoKey,
            encryptedData
        );

        // 将解密后的数据转换为字符串并解析JSON
        const decoded = new TextDecoder().decode(decrypted);
        const parsed = JSON.parse(decoded);
        return parsed;
    } catch (error) {
        console.error('Decryption error:', error);
        return encryptedText;
    }
};

// 移除目标标签页的遮罩层
async function removeTaskOverlay(tabId) {
    try {
        await chrome.scripting.executeScript({
            target: {tabId: tabId},
            world: "MAIN",
            func: () => {
                const overlay = document.getElementById('taskOverlay');
                if (overlay) {
                    overlay.remove();
                }
                // 移除动画样式（避免污染页面）
                const spinStyle = document.querySelector('style[data-for="taskOverlaySpin"]');
                if (spinStyle) {
                    spinStyle.remove();
                }
            }
        });
    } catch (error) {
        console.error('移除遮罩层失败:', error);
    }
}

async function injectTaskOverlay(tabId, msgType) {
    try {
        // 检查标签页是否存在
        const tabs = await chrome.tabs.query({active: true});
        const targetTab = tabs.find(tab => tab.id === tabId);
        if (!targetTab) {
            console.warn(`标签页 ${tabId} 不存在`);
            return;
        }

        // 第一步：先在页面注入消息接收脚本（运行在扩展上下文）
        await chrome.scripting.executeScript({
            target: {tabId: tabId},
            world: "ISOLATED", // 扩展隔离上下文，可访问chrome API
            func: (tabId, msgType) => {
                // 监听页面发送的停止任务消息
                window.addEventListener('message', (event) => {
                    if (event.source === window && event.data.type === 'requestStopTask') {
                        console.log('收到页面停止请求，转发给background');
                        // 向扩展background发送停止消息
                        chrome.runtime.sendMessage({
                            type: msgType,
                            data: null,
                            timestamp: Date.now(),
                            tabId: tabId
                        }, (response) => {
                            // 将响应结果回传给页面
                            window.postMessage({
                                type: msgType,
                                success: response?.success || false,
                                message: response?.message || '停止失败'
                            }, '*');
                        });
                    }
                });
            },
            args: [tabId, msgType]
        });

        // 第二步：注入遮罩层DOM（运行在页面上下文）
        await chrome.scripting.executeScript({
            target: {tabId: tabId},
            world: "MAIN",
            func: () => {
                // 移除已存在的遮罩层（防止重复添加）
                const existingOverlay = document.getElementById('taskOverlay');
                if (existingOverlay) {
                    existingOverlay.remove();
                }

                // 创建遮罩层容器
                const overlay = document.createElement('div');
                overlay.id = 'taskOverlay';
                overlay.style.cssText = `
                    position: fixed;
                    top: 0;
                    left: 0;
                    width: 100vw;
                    height: 100vh;
                    background-color: rgba(0, 0, 0, 0.75);
                    z-index: 999999;
                    display: flex;
                    justify-content: center;
                    align-items: center;
                    flex-direction: column;
                    backdrop-filter: blur(2px);
                    transition: opacity 0.3s ease;
                    opacity: 0;
                `;

                // 创建内容卡片
                const contentCard = document.createElement('div');
                contentCard.style.cssText = `
                    background-color: #ffffff;
                    padding: 40px 60px;
                    border-radius: 12px;
                    text-align: center;
                    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
                    min-width: 300px;
                `;

                // 加载动画
                const spinner = document.createElement('div');
                spinner.style.cssText = `
                    width: 40px;
                    height: 40px;
                    border: 4px solid #f3f3f3;
                    border-top: 4px solid #dc3545;
                    border-radius: 50%;
                    animation: spin 1s linear infinite;
                    margin: 0 auto 25px;
                `;

                // 添加动画样式（添加data属性便于后续移除）
                const style = document.createElement('style');
                style.setAttribute('data-for', 'taskOverlaySpin');
                style.textContent = `
                    @keyframes spin {
                        0% { transform: rotate(0deg); }
                        100% { transform: rotate(360deg); }
                    }
                `;
                document.head.appendChild(style);

                // 提示文本
                const taskText = document.createElement('p');
                taskText.textContent = '任务正在进行中……';
                taskText.style.cssText = `
                    font-size: 18px;
                    color: #333333;
                    margin: 0 0 30px 0;
                    font-weight: 500;
                    line-height: 1.5;
                `;

                // 停止按钮
                const stopButton = document.createElement('button');
                stopButton.textContent = '停止任务';
                stopButton.style.cssText = `
                    padding: 12px 30px;
                    background-color: #dc3545;
                    color: white;
                    border: none;
                    border-radius: 8px;
                    cursor: pointer;
                    font-size: 16px;
                    font-weight: 500;
                    transition: all 0.3s ease;
                    box-shadow: 0 4px 6px rgba(220, 53, 69, 0.2);
                `;

                // 按钮交互效果
                stopButton.onmouseover = () => {
                    stopButton.style.backgroundColor = '#bb2d3b';
                    stopButton.style.transform = 'translateY(-2px)';
                    stopButton.style.boxShadow = '0 6px 8px rgba(220, 53, 69, 0.3)';
                };
                stopButton.onmouseout = () => {
                    stopButton.style.backgroundColor = '#dc3545';
                    stopButton.style.transform = 'translateY(0)';
                    stopButton.style.boxShadow = '0 4px 6px rgba(220, 53, 69, 0.2)';
                };
                stopButton.onmousedown = () => {
                    stopButton.style.transform = 'translateY(0)';
                    stopButton.style.boxShadow = '0 2px 4px rgba(220, 53, 69, 0.2)';
                };

                // 停止按钮点击事件：通过postMessage向扩展上下文发消息
                stopButton.addEventListener('click', () => {
                    // 禁用按钮防止重复点击
                    stopButton.disabled = true;
                    stopButton.textContent = '停止中...';

                    // 向扩展隔离上下文发送停止请求（页面上下文→扩展上下文）
                    window.postMessage({type: 'requestStopTask'}, '*');

                    // 监听扩展的响应消息
                    const handleResponse = (event) => {
                        if (event.source === window && event.data.type === msgType) {
                            // 移除监听器避免内存泄漏
                            window.removeEventListener('message', handleResponse);

                            if (event.data.success) {
                                // 淡出动画后移除遮罩层
                                overlay.style.opacity = '0';
                                setTimeout(() => overlay.remove(), 300);
                            } else {
                                // 恢复按钮状态
                                stopButton.disabled = false;
                                stopButton.textContent = '停止任务';
                                alert('停止任务失败，请重试！');
                            }
                        }
                    };
                    window.addEventListener('message', handleResponse);
                });

                // 组装DOM结构
                contentCard.appendChild(spinner);
                contentCard.appendChild(taskText);
                contentCard.appendChild(stopButton);
                overlay.appendChild(contentCard);
                document.body.appendChild(overlay);

                // 淡入动画
                setTimeout(() => {
                    overlay.style.opacity = '1';
                }, 10);
            }
        });
        console.log(`已向标签页（ID: ${tabId}）注入遮罩层`);
    } catch (error) {
        console.error('注入遮罩层失败:', error);
        // 不抛出错误，避免影响主流程
    }
}
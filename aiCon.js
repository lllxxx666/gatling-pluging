// 生成唯一请求ID，用于匹配请求和响应
function generateRequestId() {
    return 'req_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// 页面上下文脚本通信通道
const scriptMessageChannel = {
    callbacks: {},

    init: function () {
        // 注入外部页面脚本以访问页面上下文
        const script = document.createElement('script');
        // 使用chrome.runtime.getURL获取扩展内脚本的完整URL
        script.src = chrome.runtime.getURL('page-context-script.js');
        script.onload = function () {
            console.log('页面上下文脚本已成功加载');
            // 脚本加载完成后删除脚本元素
            script.remove();
        };
        script.onerror = function () {
            console.error('页面上下文脚本加载失败');
        };
        (document.head || document.documentElement).appendChild(script);

        // 监听来自页面脚本的响应
        window.addEventListener('aiExtensionResponse', function (e) {
            const {requestId, success, data, error} = e.detail;
            const callback = scriptMessageChannel.callbacks[requestId];
            if (callback) {
                if (success) {
                    callback.resolve(data);
                } else {
                    callback.reject(new Error(error));
                }
                delete scriptMessageChannel.callbacks[requestId];
            }
        });
    },

    send: function (data) {
        return new Promise((resolve, reject) => {
            const requestId = generateRequestId();
            this.callbacks[requestId] = {resolve, reject};

            // 发送消息到页面脚本
            window.dispatchEvent(new CustomEvent('aiExtensionMessage', {
                detail: {requestId, data}
            }));

            // 设置超时处理
            setTimeout(() => {
                if (this.callbacks[requestId]) {
                    reject(new Error('请求超时'));
                    delete this.callbacks[requestId];
                }
            }, 30000); // 30秒超时
        });
    }
};

// 初始化通信通道
scriptMessageChannel.init();

// 使用页面上下文的fetch函数的goFetchHandle实现
function goFetchHandle(d) {
    return scriptMessageChannel.send(d);
}

// 接收来自background的消息
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    console.log('aiCon.js收到来自background的消息：', request);

    switch (request.type) {
        case 'getCreatorList'://获取达人列表
            handleGetCreatorList(request.data).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true; // 保持通道开放以支持异步响应

        case 'getAccountInfo'://获取账号信息
            handleGetAccountInfo().then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            })
            return true;

        case 'getProductList':
            handleGetProductList(request.data, request.oec_seller_id)
							.then((response) => {
								console.log(
									'aiCon.js收到来自background的getProductList响应：',
									response
								);
								sendResponse({ success: true, data: response });
							})
							.catch((err) => {
								console.log(
									'aiCon.js收到来自background的getProductList错误：',
									err
								);
								sendResponse({ success: false, error: err.message });
							});
            return true;

        case 'createInvitationGroup'://创建邀约
            handleCreateInvitationGroup(request.data,request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        case 'getRecommendedCreators'://获取邀约的推荐达人
            handleGetRecommendedCreators(request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        default :
            sendResponse({success: false, error: '未知的消息类型'});
            return false;
    }

});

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

// 处理获取达人列表的核心逻辑（基于事件通信的请求方式）
async function handleGetCreatorList(data) {
    try {
        // 优先使用传入的searchData，否则从存储中读取
        let searchData = data?.searchData ? data.searchData : await getStoredSearchData();

        // 首次查询时存储初始searchData
        if (data?.searchData) {
            await updateSearchData(searchData);
        }
        const creatorReq = {
            url: 'https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/creator/marketplace/find?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mhvl527s_YTEQcsG3_wVuR_4vvD_AZsL_4IUXSLSXWpJR&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=7495982669627427072&shop_region=US&msToken=-bHa_sduR9VT1nButVagiZIvsjk7NJF6_VF7kLZ0AUboKT_81jwq4RAm-FUN1AWu5kv9gdniaSxmjzwNhKOxvqTmNf4EBwtvDhop9p-33dMwgeJx3sk7QHrhDp36vyEx-YAJTiQ=&X-Bogus=DFSzswVYAiESIAOFCOhI8vpJlh0m&X-Gnarly=McbOrtQRlW4OPmaYl2jNm9T8wxILAZdx/M913zcFymY-ZAAc364Mlg0ofLjL-K1QB-zdWw8WTz3XKW4yFSSEVVvWO2MhQji/z0DJP1weq6oQ-zSiyFeClr/cqCw2hHF2AbI6lTNP-ytq9v3BGurJBmh1PcgE8E7otsPtNdlVl2oGMrqJsobZM2hEP4xMQACB1jnTUSslHCdL3fbdndF11naUBdINvf2ghy54y8ATko/1rclabjDGBp94U7ezpdzygi0esjvHeyhz',
            bodyData: JSON.stringify(searchData),
            method: "POST",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/creator?shop_region=US',
        };
        return goFetchHandle(creatorReq)

    } catch (error) {
        console.error('获取达人列表失败:', error);
        throw error;
    }
}

// 处理获取账户信息的核心逻辑
async function handleGetAccountInfo() {
    try {
        // 构造账户信息请求参数
        const accountReq = {
            url: 'https://affiliate.tiktokshopglobalselling.com/api/v1/affiliate/account/info?account_type=1&avatar_param[format]=webp&avatar_param[height]=84&avatar_param[width]=84&aid=6556&app_name=i18n_ecom_alliance&shop_region=US',
            method: "GET",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/platform/homepage?shop_region=US',
        };

        // 发送请求并返回结果
        return await goFetchHandle(accountReq);

    } catch (error) {
        console.error('获取账户信息失败:', error);
        throw error;
    }
}

window.addEventListener('message', function (event) {
    // 验证消息来源
    if (event.data && event.data.type === 'MESSAGE_SEND_RESULT') {
        const resultData = event.data.data;
        // 将结果转发给 background script
        chrome.runtime.sendMessage({
            type: "messageSendResult",
            data: resultData
        }, (response) => {
            if (chrome.runtime.lastError) {
                console.error("转发结果到background失败:", chrome.runtime.lastError);
            }
        });
    }
});

async function handleGetProductList(data, oecSellerId) {
    console.log(`[aiCon.js] handleGetProductList 开始发送请求:`, data);
    try {
        // 构造商品列表请求参数
        const productReq = {
            url: `https://affiliate.tiktokshopglobalselling.com/api/v1/affiliate/product_selection/list?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mi2gi91t_wXDsROS6_XDmq_4Cdz_94Gg_hUOVlGLi60PU&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`,
            method: "POST",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/target-invitation/create?enter_from=target_invitation_list&shop_region=US',
            bodyData: JSON.stringify(data)
        };

        // 发送请求并返回结果
        return await goFetchHandle(productReq);

    } catch (error) {
        console.error('获取商品列表失败:', error);
        throw error;
    }
}


async function handleCreateInvitationGroup(data,oecSellerId) {
    console.log(`[aiCon.js] handleCreateInvitationGroup 创建目标邀请:`, data);
    try {
        // 构造目标邀请请求参数
        const invitationReq = {
            url: `https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/seller/invitation_group/create?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mi2gi91t_wXDsROS6_XDmq_4Cdz_94Gg_hUOVlGLi60PU&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`,
            method: "POST",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/target-invitation/create?enter_from=target_invitation_list&shop_region=US',
            bodyData: JSON.stringify(data)
        };

        // 发送请求并返回结果
        return await goFetchHandle(invitationReq);

    } catch (error) {
        console.error('获取邀请链接失败:', error);
        throw error;
    }
}


//{
//     "code": 0,
//     "message": "success",
//     "data": {
//         "invitation": {
//             "id": "7573939633344661303",
//             "group_status": 1,
//             "delivery_requirements": {
//                 "content_option": 1
//             }
//         },
//         "share_short_url": "https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/seller/invitation_group/share/long_url/AJDvnxiYsjIb",
//         "landing_url": "https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/seller/invitation_group/share/long_url/AJDvoJK6hzOG"
//     }
// }

async function handleGetRecommendedCreators(oecSellerId) {
    console.log(`[aiCon.js] handleGetRecommendedCreators 获取推荐达人开始发送请求:`);
    try {
        // 构造推荐达人列表请求参数
        const recommendedCreatorsReq = {
            url: `https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/creator/marketplace/invitation_recommend_creator?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mi2gi91t_wXDsROS6_XDmq_4Cdz_94Gg_hUOVlGLi60PU&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`,
            method: "POST",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/target-invitation/create?enter_from=target_invitation_list&shop_region=US',
            bodyData: JSON.stringify({
                "scene": 6,
                "pagination": {
                    "page": 0,
                    "size": 20
                },
                "filter_params": {
                    "matching_strategy": 1
                },
                "common_params": {
                    "product_id_list": []
                },
                "invitation_group": {
                    "message": "",
                    "contacts_info": [
                        {
                            "title": "",
                            "field": 7,
                            "value": ""
                        },
                        {
                            "title": "",
                            "field": 46,
                            "value": "",
                            "country_code": "AF#93"
                        }
                    ],
                    "free_sample_rule": {
                        "has_free_sample": false,
                        "is_free_sample_auto_review": false
                    },
                    "end_time": "0",
                    "product_list": [],
                    "creator_id_list": [],
                    "delivery_requirements": {
                        "content_option": 1
                    }
                }
            })
        };

        // 发送请求并返回结果
        return await goFetchHandle(recommendedCreatorsReq);
    } catch (error) {
        console.error('获取推荐达人失败:', error);
        throw error;
    }
}





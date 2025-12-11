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
            handleGetCreatorList(request.data, request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true; // 保持通道开放以支持异步响应

        case 'getShopInfo'://获取店铺信息
            handleGetShopInfo().then((response) => {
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

        case 'initTargetInvitation':
            handleInitTargetInvitation(request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        case 'createInvitationGroup'://创建邀约分组
            handleCreateInvitationGroup(request.data, request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        case 'resolveInvitationGroup':
            handleResolveInvitationGroup(request.data, request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        case 'getRecommendedCreators'://获取邀约的推荐达人
            handleGetRecommendedCreators(request.oec_seller_id, request.page).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        case 'inviteCreatorsToGroup'://邀约达人到指定分组
            handleInviteCreatorsToGroup(request.data, request.oec_seller_id).then((response) => {
                sendResponse({success: true, data: response});
            }).catch(err => {
                sendResponse({success: false, error: err.message});
            });
            return true;

        case 'getCreatorDetail':
            handleGetCreatorDetail(request.data, request.oec_seller_id).then((response) => {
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

// 处理获取达人列表的核心逻辑（基于事件通信的请求方式）
async function handleGetCreatorList(data, oecSellerId) {
    try {
        // 获取当前页面URL
        const currentUrl = window.location.origin;
        let url;
        let referrer;
        switch (currentUrl) {
            case 'https://affiliate.tiktokshopglobalselling.com':
                url = currentUrl + `/api/v1/oec/affiliate/creator/marketplace/find?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mhvl527s_YTEQcsG3_wVuR_4vvD_AZsL_4IUXSLSXWpJR&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`
                referrer = currentUrl + `/connection/creator?shop_region=US`
                break;

            case 'https://partner.us.tiktokshop.com':
                url = currentUrl + `/api/v1/oec/affiliate/creator/marketplace/4partner/find?user_language=zh-CN&partner_id=${oecSellerId}&aid=359713&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mhvl527s_YTEQcsG3_wVuR_4vvD_AZsL_4IUXSLSXWpJR&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai`
                referrer = currentUrl + `/affiliate-cmp/creator?market=100`
                break;

            default:
                throw new Error('请切换到达人广场再次请求');
        }

        const creatorReq = {
            url: url,
            bodyData: JSON.stringify(data),
            method: "POST",
            contentType: "application/json",
            referrer: referrer,
        };
        return goFetchHandle(creatorReq)

    } catch (error) {
        console.error('获取达人列表失败:', error);
        throw error;
    }
}

// 处理获取账户信息的核心逻辑
async function handleGetShopInfo() {
    try {
        // 构造账户信息请求参数
        const shopReq = {
            url: 'https://affiliate.tiktokshopglobalselling.com/api/v1/affiliate/account/info?account_type=1&avatar_param[format]=webp&avatar_param[height]=84&avatar_param[width]=84&aid=6556&app_name=i18n_ecom_alliance&shop_region=US',
            method: "GET",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/platform/homepage?shop_region=US',
        };

        // 发送请求并返回结果
        return await goFetchHandle(shopReq);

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

async function handleInitTargetInvitation(oecSellerId){
    try {
        const validInviteGroupList = [];
        const statuses = [
            { status: 1,  referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/target-invitation?shop_region=US&tab=1' },
            { status: 2, referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/target-invitation?shop_region=US&tab=2' }
        ];
        for (const status of statuses) {
            let curPage = 1;
            let hasMore = true;

            while (hasMore) {
                const data = {
                    "search_params": {
                        "query_items": [],
                        "filter_accept_status": 3
                    },
                    "invitation_group_status": status.status,
                    "page_size": 100,
                    "cur_page": curPage
                }
                const url = `https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/seller/invitation_group/search?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_miwhwd8x_F7XPoNoe_LJBP_4l6Q_9rBO_En3AUCoq1YMj&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`;

                // 构造目标邀请请求参数
                const invitationGroupSearchReq = {
                    url: url,
                    method: "POST",
                    contentType: "application/json",
                    referrer: status.referrer,
                    bodyData: JSON.stringify(data)
                };

                const resultData =await goFetchHandle(invitationGroupSearchReq);
                if (resultData.code === 0 &&
                    resultData.data &&
                    Array.isArray(resultData.data.invitation_list) &&
                    resultData.data.invitation_list.length > 0) {
                    // 从返回数据中提取邀请组ID列表
                    const invitation_list = resultData.data.invitation_list;
                    const invitation_id_list = invitation_list.map((item) => item.id);
                    validInviteGroupList.push(...invitation_id_list);

                    // 检查是否还有更多页面
                    hasMore = resultData.data.has_more;
                    curPage++;
                } else {
                    // 如果没有更多数据，则停止循环
                    hasMore = false;
                }
            }
        }
        return validInviteGroupList;

    } catch (error) {
        console.error('初始化目标邀请失败:', error);
        throw error;
    }
}

async function handleCreateInvitationGroup(data, oecSellerId) {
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

async function handleResolveInvitationGroup(data,oecSellerId) {
    try {
        // 构造解决邀约冲突请求参数
        const resolveReq = {
            url: `https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/seller/invitation_group/conflict_check/resolve?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`,
            method: "POST",
            contentType: "application/json",
            referrer: `https://affiliate.tiktokshopglobalselling.com/connection/target-invitation/edit?enter_from=target_invitation_detail_page&enter_collapse=target_select_creators&enter_method=edit_creators&shop_region=US`,
            bodyData: JSON.stringify(data)
        };

        return await goFetchHandle(resolveReq);
    }
    catch (error) {
        console.error('获取邀请链接失败:', error);
        throw error;
    }
}

async function handleGetRecommendedCreators(oecSellerId, page) {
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
                    "page": page,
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


// 邀约达人到指定分组
async function handleInviteCreatorsToGroup(data, oecSellerId) {
    console.log(`[aiCon.js] handleInviteCreatorsToGroup 邀约达人到分组:`, data);
    try {
        // 构造邀约达人请求参数
        const inviteReq = {
            url: `https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/seller/invitation_group/creators_add?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_mi2gi91t_wXDsROS6_XDmq_4Cdz_94Gg_hUOVlGLi60PU&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`,
            method: "POST",
            contentType: "application/json",
            referrer: 'https://affiliate.tiktokshopglobalselling.com/connection/creator?shop_region=US',
            bodyData: JSON.stringify(data)
        };

        // 发送请求并返回结果
        return await goFetchHandle(inviteReq);

    } catch (error) {
        console.error('邀约达人失败:', error);
        throw error;
    }
}

async function handleGetCreatorDetail(data, oecSellerId) {
    console.log(`[aiCon.js] handleGetCreatorDetail 获取达人详情开始发送请求:`, data);
    try {
        // 构造达人详情请求参数
        const creatorDetailReq = {
            url: `https://affiliate.tiktokshopglobalselling.com/api/v1/oec/affiliate/creator/marketplace/profile?user_language=zh-CN&aid=6556&app_name=i18n_ecom_alliance&device_id=0&fp=verify_midxzapm_jX7yby8f_pScM_49hr_ACWK_B0kdNnz9duhP&device_platform=web&cookie_enabled=true&screen_width=2560&screen_height=1440&browser_language=zh-CN&browser_platform=Win32&browser_name=Mozilla&browser_version=5.0+(Windows+NT+10.0%3B+Win64%3B+x64)+AppleWebKit%2F537.36+(KHTML,+like+Gecko)+Chrome%2F142.0.0.0+Safari%2F537.36&browser_online=true&timezone_name=Asia%2FShanghai&oec_seller_id=${oecSellerId}&shop_region=US`,
            method: "POST",
            contentType: "application/json",
            referrer: `https://affiliate.tiktokshopglobalselling.com/connection/creator/detail&shop_region=US`,
            bodyData: JSON.stringify(data)
        };

        // 发送请求并返回结果
        return await goFetchHandle(creatorDetailReq);

    } catch (error) {
        console.error('获取达人详情失败:', error);
        throw error;
    }
}
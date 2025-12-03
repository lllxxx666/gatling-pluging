// 显示TikTok标签页信息
function displayTiktokTabs(response) {
    try {
        // 查找或创建结果显示区域
        let resultContainer = document.getElementById('tiktok-tabs-result');
        if (!resultContainer) {
            resultContainer = document.createElement('div');
            resultContainer.id = 'tiktok-tabs-result';
            resultContainer.style.marginTop = '20px';
            resultContainer.style.padding = '15px';
            resultContainer.style.backgroundColor = '#f8f9fa';
            resultContainer.style.borderRadius = '8px';
            resultContainer.style.border = '1px solid #dee2e6';
            resultContainer.style.maxHeight = '400px';
            resultContainer.style.overflowY = 'auto';

            // 查找合适的位置插入结果容器
            const buttonGroup = document.querySelector('.button-group');
            if (buttonGroup) {
                buttonGroup.parentNode.insertBefore(resultContainer, buttonGroup.nextSibling);
            } else {
                // 如果没有button-group，就添加到body末尾
                document.body.appendChild(resultContainer);
            }
        }

        // 清空之前的内容
        resultContainer.innerHTML = '';

        // 创建标题
        const title = document.createElement('h3');
        title.textContent = 'TikTok标签页搜索结果';
        title.style.marginTop = '0';
        title.style.color = '#333';
        resultContainer.appendChild(title);

        // 检查响应是否成功
        if (!response.success && response.error) {
            const errorDiv = document.createElement('div');
            errorDiv.style.color = 'red';
            errorDiv.style.padding = '10px';
            errorDiv.style.backgroundColor = '#f8d7da';
            errorDiv.style.borderRadius = '4px';
            errorDiv.textContent = `错误: ${response.error}`;
            resultContainer.appendChild(errorDiv);
            return;
        }

        // 显示找到的标签页数量
        const countDiv = document.createElement('div');
        countDiv.style.marginBottom = '15px';
        countDiv.style.fontWeight = 'bold';
        countDiv.textContent = `找到 ${response.totalCount || 0} 个包含TikTok的标签页`;
        resultContainer.appendChild(countDiv);

        // 如果有标签页，显示详细信息
        if (response.tabs && response.tabs.length > 0) {
            const tabsList = document.createElement('ul');
            tabsList.style.listStyle = 'none';
            tabsList.style.padding = '0';
            tabsList.style.margin = '0';

            response.tabs.forEach(tab => {
                const tabItem = document.createElement('li');
                tabItem.style.padding = '10px';
                tabItem.style.marginBottom = '8px';
                tabItem.style.backgroundColor = tab.active ? '#e3f2fd' : '#ffffff';
                tabItem.style.border = '1px solid #ddd';
                tabItem.style.borderRadius = '4px';

                // 标题
                const tabTitle = document.createElement('div');
                tabTitle.style.fontWeight = 'bold';
                tabTitle.style.marginBottom = '5px';
                tabTitle.textContent = tab.title || '无标题';

                // URL
                const tabUrl = document.createElement('div');
                tabUrl.style.color = '#666';
                tabUrl.style.fontSize = '0.9em';
                tabUrl.style.wordBreak = 'break-all';
                tabUrl.textContent = tab.url || '无URL';

                // 状态
                const tabStatus = document.createElement('div');
                tabStatus.style.marginTop = '5px';
                tabStatus.style.fontSize = '0.8em';
                tabStatus.style.color = '#888';
                tabStatus.textContent = tab.active ? '当前活动标签页' : '非活动标签页';

                tabItem.appendChild(tabTitle);
                tabItem.appendChild(tabUrl);
                tabItem.appendChild(tabStatus);
                tabsList.appendChild(tabItem);
            });

            resultContainer.appendChild(tabsList);
        } else {
            const noResultsDiv = document.createElement('div');
            noResultsDiv.style.padding = '20px';
            noResultsDiv.style.textAlign = 'center';
            noResultsDiv.style.color = '#666';
            noResultsDiv.textContent = '没有找到包含TikTok的标签页';
            resultContainer.appendChild(noResultsDiv);
        }

        // 显示时间戳
        const timestampDiv = document.createElement('div');
        timestampDiv.style.marginTop = '15px';
        timestampDiv.style.fontSize = '0.8em';
        timestampDiv.style.color = '#888';
        timestampDiv.style.textAlign = 'right';
        const timestamp = new Date(response.timestamp || Date.now());
        timestampDiv.textContent = `查询时间: ${timestamp.toLocaleString()}`;
        resultContainer.appendChild(timestampDiv);

    } catch (error) {
        console.error('显示TikTok标签页信息失败:', error);
    }
};
// 监听来自父窗口（Chrome插件popup）的消息
window.addEventListener('message', function (event) {
    console.log(`[${new Date().toLocaleTimeString()}] ${JSON.stringify(event.data)}`)
    // 处理特定类型的消息
    if (event.data && typeof event.data === 'object') {
        if (event.data.type === 'backgroundResponse') {
            console.log('收到后台响应:', event.data.response);
            // 可以在这里添加额外的响应处理逻辑
        } else if (event.data.type === 'backgroundMessage') {
            console.log('收到后台消息:', event.data.message);
            // 可以在这里添加额外的消息处理逻辑
        } else if (event.data.type === 'tiktokTabsResponse') {
            console.log('收到TikTok标签页响应:', event.data);
            displayTiktokTabs(event.data);
        }
    }
});

function getAccountInfo(){
    window.parent.postMessage({
        type: 'getAccountInfo', data: null, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function getCookies() {
    window.parent.postMessage({
        type: 'getCookies', data: null, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function setLocalStorage() {
    const data = {
        "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJJRCI6NzAsIlBsYXRmb3JtIjoxLCJpc3MiOiJnby1hY2NvdW50LXNob3AtcmVwbHktY2xpZW50IiwibmJmIjoxNzY0NjYzMDU0fQ.yp7LGVrKO5sClyLX1qisVl5hv9KsHu99qTwounazH4M",
        "accessCodes": [
            "Institution"
        ],
        "isLockScreen": false,
        "platform": 1
    }
    window.parent.postMessage({
        type: 'setLocalStorage', data: data, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function targetInvitation(){
    const invitation = {
        "invitation_group": {
            "name": "邀约名称",
            "message": "Would you like to be a partner of AhmyLion Eye Lamp?\nStandard 100Hz lights cause eye strain and increase myopia risk. Our breakthrough DC technology delivers a gentle 30Hz light - the most comfortable frequency for human eyes.\nPerfect for book lovers, students, and anyone who values eye health. Enjoy fatigue-free reading day or night.\nLet's work together! We offer commission partnerships to spread healthier reading habits. Join us in creating a more comfortable reading environment for all",
            "contacts_info": [
                {
                    "title": "",
                    "field": 7,
                    "value": "ahmylionlamp@gmail.com"
                },
                {
                    "title": "",
                    "field": 46,
                    "value": "13333333333",
                    "country_code": "CN#86"
                }
            ],
            "free_sample_rule": {
                "has_free_sample": false,
                "is_free_sample_auto_review": false
            },
            "end_time": "1764403199000",
            "product_list": [
                {
                    "product_id": "1731565180401651968",
                    "target_commission": 100
                },
                {
                    "product_id": "1731329968773828864",
                    "target_commission": 100
                }
            ],
            "creator_id_list": [
                {
                    "base_info": {
                        "creator_id": "",
                        "nick_name": "",
                        "creator_oec_id": "7496144024091134749"
                    }
                }
            ],
            "delivery_requirements": {
                "content_option": 1
            }
        },
        "search_creator":{"algorithm": 1, "filter_params": {}, "pagination": {"page": 0, "size": 12}, "query": ""},//达人搜索条件
        "send_message":{
            "is_benchmark_shop": false,//是否对标店铺
            "need_send_num":100,//需要发送的达人数量
            "filter_day":7,//过滤重复达人(天)
        },
        "account_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJJRCI6MzcsIlBsYXRmb3JtIjowLCJpc3MiOiJnby1hY2NvdW50LXNob3AtcmVwbHktY2xpZW50IiwibmJmIjoxNzYzNTE4NzcyfQ.3WhnUI2Jtu3NLFgakY2Mxtqgh8CSUEMRp3y-Apxm3QQ"
    }
    window.parent.postMessage({
        type: 'targetInvitation', data: invitation, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function stopTargetInvitation(){
    window.parent.postMessage({
        type: 'stopTargetInvitation', data: null, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function closeMessageWindow() {
    window.parent.postMessage({
        type: 'closeMessageWindow', data: null, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function openMessageWindow() {
    window.parent.postMessage({
        type: 'openMessageWindow',
        data: {creator_id: '7495159004837742851', shop_id: '7496179439303297628'},
        timestamp: Date.now(),
        origin: window.location.href
    }, '*');
    page++;
}

let page = 0;

function sendMessage() {

    const searchData = {
        "search_creator":{"algorithm": 1, "filter_params": {}, "pagination": {"page": 0, "size": 12}, "query": ""},//达人搜索条件
        "send_message":{
            "is_benchmark_shop": false,//是否对标店铺
            "need_send_num":100,//需要发送的达人数量
            "filter_day":7,//过滤重复达人(天)
            "message_type":[//消息类型(上限5条，文字:type=text;图片type=image;商品卡type=goods;)
                {"content": "hello", "type": "text"},
                {"content": "hello", "type": "goods","productSelectType":"id"},
                {"content": "hello", "type": "goods","productSelectType":"name"},
                {"content": "hello", "type": "text"}
            ]
        }
    }
    window.parent.postMessage({
        type: 'sendMessage', data: searchData, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function getOptionList() {
    window.parent.postMessage({
        type: 'getOptionList', data: {page: 1}, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function getProductList() {
    const searchData = {
        "page_size": 20,
        "cur_page": 1,
        "source": 2,
        "search_params": [
            {
                "key": 1,
                "search_type": 1,
                "value": ""
            }
        ]
    }
    window.parent.postMessage({
        type: 'getProductList', data: searchData, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function getTiktokTabs() {
    window.parent.postMessage({
        type: 'getTiktokTabs', timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function creatorsCollect(){
    const creatorsList =["finds_by_mama_rach","达人2","达人3","达人4"]
    window.parent.postMessage({
        type: 'creatorsCollect', data: creatorsList, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

function stopCreatorsCollect(){
    window.parent.postMessage({
        type: 'stopCreatorsCollect', data: null, timestamp: Date.now(), origin: window.location.href
    }, '*');
}

// 为所有按钮添加点击事件处理
document.addEventListener('DOMContentLoaded', function () {
    // 添加主动连接测试函数，可用于调试
    window.testConnection = function () {
        try {
            window.parent.postMessage({
                type: 'connectionTest', timestamp: Date.now(), origin: window.location.href
            }, '*');
            console.log('连接测试消息已发送');
            return true;
        } catch (error) {
            console.error('连接测试失败:', error);
            return false;
        }
    };


});
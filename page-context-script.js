// 页面上下文脚本 - 可以访问页面自定义的fetch函数
window.addEventListener('aiExtensionMessage', async function (e) {
    const {requestId, data} = e.detail;
    try {
        if (data && data.url) {
            // 检查是否为GET请求
            const isGetRequest = (data.method || 'POST').toUpperCase() === 'GET';

            // 对于GET请求，不需要bodyData；对于其他请求，需要bodyData
            if (isGetRequest || data.bodyData) {
                // 使用页面环境中的自定义fetch函数
                const response = await window.fetch(data.url, {
                    method: data.method || 'POST',
                    headers: {
                        'Content-Type': data.contentType || 'application/json'
                    },
                    referrer: data.referrer,
                    body: isGetRequest ? undefined : data.bodyData
                });

                if (!response.ok) {
                    throw new Error('HTTP error! status: ' + response.status);
                }

                const resultData = await response.json();

                // 发送成功响应
                window.dispatchEvent(new CustomEvent('aiExtensionResponse', {
                    detail: {
                        requestId: requestId,
                        success: true,
                        data: resultData
                    }
                }));
            } else {
                throw new Error('数据不完整，缺少必要参数');
            }
        } else {
            throw new Error('数据不完整，缺少必要参数');
        }
    } catch (error) {
        // 发送错误响应
        window.dispatchEvent(new CustomEvent('aiExtensionResponse', {
            detail: {
                requestId: requestId,
                success: false,
                error: error.message
            }
        }));
    }
});

// 添加RPA相关功能到页面上下文，供注入代码调用
window.rpa = {
    // 延迟
    sleep: function (ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    },
    // 等待元素出现
    waitElement: async function (selector, timeout = 30) {
        for (let i = 0; i < timeout * 2; i++) {
            await this.sleep(500);
            const element = document.querySelector(selector);
            if (element) {
                return element;
            }
        }
        return null;
    },
    // 检查元素是否在视口中可见
    elementIsVisible: function (element) {
        const rect = element.getBoundingClientRect();
        return (
            rect.top >= 0 &&
            rect.left >= 0 &&
            rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) &&
            rect.right <= (window.innerWidth || document.documentElement.clientWidth)
        );
    },
    // 滚动元素到可见区域
    elementMoveVisible: function (element) {
        while (!this.elementIsVisible(element)) {
            element.scrollIntoView({behavior: "smooth", block: "center", inline: "center"});
        }
    },
    // 输入文本
    inputText: async function (element, text) {
        element.focus();
        element.select();
        document.execCommand("insertHTML", false, text);
    },
    // 点击按钮
    clickButton: async function (element, reactPropsKey = "__reactProps") {
        if (!element) {
            throw "无效元素无法点击";
        }
        this.elementMoveVisible(element);
        try {
            const clickHandler = this.getClick(element, 10, reactPropsKey);
            if (clickHandler) {
                const mockEvent = {
                    target: element,
                    currentTarget: element,
                    stopPropagation: () => {
                    },
                    preventDefault: () => {
                    }
                };
                clickHandler(mockEvent);
            } else {
                element.click();
            }
        } catch (e) {
            console.error("点击元素时发生错误:", e, element);
        }
    },
    getClick: function (element, depth, propKey) {
        if (depth > 0) {
            const key = Object.keys(element).find(key => key.includes(propKey));
            if (key && element[key].onClick) {
                return element[key].onClick;
            } else if (element.parentNode) {
                depth--;
                return this.getClick(element.parentNode, depth, propKey);
            }
        }
        return null;
    },
    // 发送图片URL
    async sendImageUrl(imageData) {
        try {
            const base64Data = imageData.replace(/^data:image\/(png|jpeg|jpg);base64,/, '');
            const binaryString = atob(base64Data);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            let imageBlob = new Blob([bytes], {type: 'image/png'});

            const textareaElement = document.querySelector("textarea");
            const imageFile = new File([imageBlob], new Date().getTime() + ".png", {
                'type': imageBlob.type || 'image/png'
            });

            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(imageFile);

            const pasteEvent = new ClipboardEvent("paste", {
                'bubbles': true,
                "cancelable": true,
                "clipboardData": dataTransfer
            });

            let reactPropKey = Object.keys(textareaElement).find(key =>
                key.startsWith("__reactProps")
            );

            if (textareaElement[reactPropKey] && textareaElement[reactPropKey].onPaste) {
                textareaElement[reactPropKey].onPaste(pasteEvent);
            }
            return true;
        } catch (error) {
            console.error("获取图片数据失败:", error);
            return false;
        }
    },
};

// 发送文本内容
window.SendTextContent = async function (textContent) {
    const sendButton = await window.rpa.waitElement(".arco-btn-primary", 10);
    if (!sendButton) {
        throw "未找到发送按钮";
    }
    if (textContent === "") {
        return false;
    }
    await window.rpa.sleep(500);
    const textInput = await window.rpa.waitElement("#imTextarea", 10);
    if (!textInput) {
        throw "未找到文本输入框";
    }
    await window.rpa.inputText(textInput, textContent);
    await window.rpa.sleep(1000);
    await window.rpa.clickButton(sendButton);
    console.log("发送文本成功");
    return true;
};

// 发送图片
window.SendImage = async function (imageUrl) {
    const sendButton = await window.rpa.waitElement(".arco-btn-primary", 10);
    if (!sendButton) {
        throw "未查找到发送按钮";
    }
    if (imageUrl === '') {
        return false;
    }
    await window.rpa.sleep(500);
    if (!(await window.rpa.sendImageUrl(imageUrl))) {
        console.info("处理上传图片失败");
        return false;
    }
    await window.rpa.sleep(1000);
    const imageSendButton = document.querySelector('.zoomModal-enter-done .arco-btn-primary');
    await window.rpa.clickButton(imageSendButton);
    await window.rpa.sleep(1000);
    console.log("发送图片成功");
    return true;
};

// 发送商品卡
window.SendGoodsCard = async function (message) {
    const sendButton = await window.rpa.waitElement(".arco-btn-primary", 10);
    if (!sendButton) {
        throw "未查找到发送按钮";
    }
    if (message.content === '') {
        return false;
    }
    const tabElements = document.querySelector("#arco-tabs-0-tab-1 > span > span > div > div:nth-child(1)");
    await window.rpa.clickButton(tabElements);
    await window.rpa.sleep(1000);
    const searchInput = await window.rpa.waitElement("#arco-tabs-0-panel-1 > div > div > div.m4b-input-group-select > div.arco-input-group-wrapper.arco-input-group-wrapper-default.arco-input-has-suffix.arco-input-search.m4b-input-search.cursor-pointer.m4b-input-group-select-child > span > span > input");
    if (!searchInput) {
        throw "未找到搜索输入框";
    }

    if (message.productSelectType === "id") {
        const selectTrigger = document.querySelector("#arco-tabs-0-panel-1 > div > div > div.m4b-input-group-select > div.arco-select.arco-select-single.arco-select-size-default.m4b-select.m4b-new-select.m4b-select.m4b-input-group-select-child.m4b-select-has-tooltip-error.m4b-select-multiple-nowrap")
        await window.rpa.clickButton(selectTrigger);
        await window.rpa.sleep(1000);
        const idOption = document.querySelector('li[role="option"]:not(.arco-select-option-selected)');
        if (idOption) {
            await window.rpa.clickButton(idOption);
            await window.rpa.sleep(500);
        }
    }
    await window.rpa.inputText(searchInput, message.content);
    await window.rpa.sleep(1000);
    const searchIcon = document.getElementById("workbench-container").getElementsByClassName("arco-input-group-suffix")[0];
    await window.rpa.clickButton(searchIcon);
    await window.rpa.sleep(2000);
    let sendButtons = document.getElementById("workbench-container").getElementsByClassName("arco-btn-primary-text");
    if (sendButtons.length === 0) {
        throw "未找到商品";
    }
    console.log(sendButtons[0]);
    console.log("发送商品卡成功");
    return true;
};

// 消息发送主函数
window.sendMessageToCreator = async function (scriptParams) {
    try {
        try {
            const sendButton = await window.rpa.waitElement(".arco-btn-primary", 10);
            if (!sendButton) {
                throw "未查找到发送按钮";
            }
        } catch (e) {
            return {success: false, work_status: false, error: '私信页面加载失败 请检查网络环境'};
        }

        const errorModalContent = document.querySelector(".arco-modal-content");
        if (errorModalContent) {
            const modalText = errorModalContent.textContent.trim();
            return {success: false, work_status: false, error: modalText};
        }

        let sendSuccess = false;
        let chatMsgItems = Array.isArray(scriptParams) ? scriptParams :
            (scriptParams.message_type || []);

        if (!Array.isArray(chatMsgItems) || chatMsgItems.length === 0) {
            console.log("没有消息需要发送");
            return {success: false, work_status: false, error: '请填写需要发送的内容'};
        }

        for (let i = 0; i < chatMsgItems.length; i++) {
            const messageItem = chatMsgItems[i];
            if (!messageItem || !messageItem.type) {
                console.log(`第${i}条消息格式不正确，跳过`);
                continue;
            }

            switch (messageItem.type) {
                case "text":
                    try {
                        sendSuccess = await window.SendTextContent(messageItem.content);
                        if (!sendSuccess) {
                            console.log("发送文本失败");
                            return {success: false, work_status: true, error: '发送文本失败'};
                        }
                    } catch (error) {
                        console.error("发送文本时出错:", error);
                        return {success: false, work_status: true, error: '发送文本失败'};
                    }
                    break;
                case "image":
                    try {
                        sendSuccess = await window.SendImage(messageItem.content);
                        if (!sendSuccess) {
                            console.log("发送图片失败");
                            return {success: false, work_status: true, error: '发送图片失败'};
                        }
                    } catch (error) {
                        console.error("发送图片时出错:", error);
                        return {success: false, work_status: true, error: '发送图片失败'};
                    }
                    break;
                case "goods":
                    try {
                        sendSuccess = await window.SendGoodsCard(messageItem);
                        if (!sendSuccess) {
                            console.log("发送商品失败");
                            return {success: false, work_status: true, error: '发送商品失败'};
                        }
                    } catch (error) {
                        console.error("发送商品时出错:", error);
                        return {success: false, work_status: true, error: '发送商品失败'};
                    }
                    break;
                default:
                    console.log(`不支持的消息类型: ${messageItem.type}`);
                    break;
            }

            // 消息间隔
            await window.rpa.sleep(1000);
        }

        await window.rpa.sleep(1000);
        return {success: true, work_status: true};

    } catch (error) {
        console.error("出现运行私信错误：" + error);
        return {success: false, work_status: false};
    }
};
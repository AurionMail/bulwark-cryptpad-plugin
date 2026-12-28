# CryptPad for Bulwark Mail
CryptPad integration with Bulwark, finally!

Like the OpenPGP and Aurion PGP plugins, this plugin is inspired by an official offcial plugin, the Nextcloud plugin. Thanks to Linus Rath for his invaluable work!

## How does it work?
```mermaid
flowchart TD
    Cryptpad[CryptPad Server] <-->|"WebSocket"| SDK

    subgraph PAD["Origin: pad"]
        SDK["CryptPad Browser SDK"]
        Proxy["Proxy iframe at https://pad.example.org/cryptpad_sdk_proxy.html"]
    end

    subgraph WEBMAIL["Origin: webmail"]
        Back["Background Plugin Iframe"]
        Front1["Front Iframe (File app)"]
        Front2["Front Iframe (Dialog)"]
    end

    SDK <--> Proxy
    Back <-->|"postMessage"| Proxy
    Front1 -->|"postMessage"| Back
    Front2 -->|"postMessage"| Back

```

### Why don't we use the SDK directly in the plugin?

It is no longer possible for a plugin to make network requests itself. All requests are sent to the Bulwark Proxy, which checks the origin against the manifest. However, the proxy doesn't support WebSockets. We can only make basic JSON requests, which is fine for the Aurion plugin. Here, however, CryptPad relies on a WebSocket to get live updates of the user tree (the list of all documents in CryptDrive with links) and to upload files. So we delegate this part to an iframe, which can do everything it needs to.

### Why is it not integrated into the Bulwark Aurion Plugin?

* This plugin was built from the Nextcloud plugin. We just replaced the WebDAV/Nextcloud parts with the CryptPad proxy.
* Without much effort, it could become a CryptPad integration working without Aurionmail.
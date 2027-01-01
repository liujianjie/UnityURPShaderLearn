using UnityEngine;

/// <summary>
/// Chapter 15.1 消融效果运行时驱动脚本：按 burnSpeed 循环推进材质的 _BurnAmount（0 → 1）。
/// 对应 Scene_15_1消融.unity 中 Cube 原本挂载的缺失脚本字段（material / burnSpeed）。
/// </summary>
public class BurnHelper : MonoBehaviour
{
    [Tooltip("留空时自动从当前物体 Renderer.material 获取运行时副本，避免 Play 模式改脏磁盘材质资产")]
    public Material material;

    [Tooltip("每秒推进的燃烧进度（0.3 表示约 3.33 秒烧完一轮并重新开始）")]
    [Range(0.01f, 1.0f)]
    public float burnSpeed = 0.3f;

    // 预哈希 Shader 属性 ID，避免每帧用字符串查表。
    private static readonly int BurnAmountId = Shader.PropertyToID("_BurnAmount");

    private float _burnAmount;
    private bool _createdRuntimeMaterial;

    private void Start()
    {
        if (material == null)
        {
            Renderer targetRenderer = GetComponent<Renderer>();
            if (targetRenderer != null)
            {
                // 这里刻意用 .material（而非 .sharedMaterial）创建运行时实例副本：
                // 改写 .sharedMaterial 会直接污染磁盘上的 DissolveMat.mat，退出 Play 后进度不会复原。
                material = targetRenderer.material;
                _createdRuntimeMaterial = true;
            }
        }

        // 若物体无 Renderer、未挂材质或材质 Shader 不含 _BurnAmount，提前停用避免每帧空跑/报错。
        if (material == null || !material.HasProperty(BurnAmountId))
        {
            Debug.LogWarning($"[BurnHelper] 未找到包含 _BurnAmount 属性的可用材质：{name}", this);
            enabled = false;
            return;
        }

        _burnAmount = 0.0f;
        material.SetFloat(BurnAmountId, _burnAmount);
    }

    private void Update()
    {
        // Mathf.Repeat 让进度在 [0, 1) 之间无缝循环，便于反复观察完整消融过程。
        _burnAmount = Mathf.Repeat(Time.time * burnSpeed, 1.0f);
        material.SetFloat(BurnAmountId, _burnAmount);
    }

    private void OnDestroy()
    {
        // 仅销毁本脚本通过 Renderer.material 创建的运行时副本，防止内存泄露且绝不误删外部拖入的材质资产。
        if (_createdRuntimeMaterial && material != null)
        {
            Destroy(material);
        }
    }
}
